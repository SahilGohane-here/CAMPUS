import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { asyncHandler, badRequest, forbidden, notFound } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';
import { cleanupStoredFiles, extractAttachmentFileKeys } from '../storage/pgStorageService.js';

export const createCommunitySchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional().default(''),
  category: z.string().trim().max(80).optional().default('General Study'),
  coverKey: z.string().max(350).optional().nullable(),
  visibility: z.enum(['public', 'private']).optional().default('public'),
  rules: z.string().trim().max(2000).optional().default(''),
});

export const updateCommunitySchema = createCommunitySchema.partial().extend({
  onlyStaffCanPost: z.boolean().optional(),
});

export const communityPostSchema = z.object({
  title: z.string().trim().max(180).optional().default(''),
  content: z.string().trim().min(1).max(5000),
  postKind: z.enum(['post', 'announcement', 'resource']).optional().default('post'),
  attachments: z.array(z.any()).max(20).optional().default([]),
  isPinned: z.boolean().optional().default(false),
});

export const communityMessageSchema = z.object({
  content: z.string().trim().max(4000).optional().default(''),
  attachments: z.array(z.any()).max(10).optional().default([]),
});

function slugify(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90);
  return `${base || 'community'}-${Math.random().toString(36).slice(2, 7)}`;
}

async function getCommunityMembership(communityId, userId) {
  const res = await query(
    'SELECT * FROM community_members WHERE community_id = $1 AND user_id = $2',
    [communityId, userId]
  );
  return res.rows[0] || null;
}

function isCommunityStaff(role) {
  return role === 'owner' || role === 'admin' || role === 'moderator';
}

export const listCommunities = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const term = `%${q}%`;

  const [myRes, allPublicRes, countsRes] = await Promise.all([
    query(
      `SELECT com.*, cm.role AS my_role, cm.is_muted
       FROM communities com
       JOIN community_members cm ON cm.community_id = com.id AND cm.user_id = $1
       WHERE ($2 = '' OR LOWER(com.name) LIKE $3 OR LOWER(com.category) LIKE $3)
       ORDER BY com.created_at DESC`,
      [req.user.id, q, term]
    ),
    query(
      `SELECT com.*
       FROM communities com
       WHERE com.visibility = 'public'
         AND ($1 = '' OR LOWER(com.name) LIKE $2 OR LOWER(com.category) LIKE $2 OR LOWER(com.description) LIKE $2)
       ORDER BY com.created_at DESC
       LIMIT 40`,
      [q, term]
    ),
    query('SELECT community_id, COUNT(*)::int AS cnt FROM community_members GROUP BY community_id'),
  ]);

  const countMap = new Map(countsRes.rows.map((r) => [r.community_id, Number(r.cnt)]));
  const myIds = new Set(myRes.rows.map((c) => c.id));

  res.json({
    myCommunities: myRes.rows.map((c) => ({ ...c, member_count: countMap.get(c.id) || 1 })),
    discoverCommunities: allPublicRes.rows
      .filter((c) => !myIds.has(c.id))
      .slice(0, 30)
      .map((c) => ({ ...c, member_count: countMap.get(c.id) || 1 })),
  });
});

export const createCommunity = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const slug = slugify(data.name);

  // Any student or teacher can create and own a community
  const community = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO communities (owner_id, name, slug, description, category, cover_key, visibility, rules)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        req.user.id,
        data.name,
        slug,
        data.description,
        data.category,
        data.coverKey || null,
        data.visibility,
        data.rules,
      ]
    );
    const created = ins.rows[0];
    await client.query(
      `INSERT INTO community_members (community_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [created.id, req.user.id]
    );
    return created;
  });

  res.status(201).json({ community: { ...community, my_role: 'owner', member_count: 1 } });
});

export const getCommunityDetail = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const comRes = await query(
    `SELECT com.*, u.full_name AS owner_name, u.username AS owner_username, u.is_teacher AS owner_is_teacher
     FROM communities com
     JOIN users u ON u.id = com.owner_id
     WHERE com.id = $1`,
    [id]
  );
  if (comRes.rowCount === 0) throw notFound('Community not found');
  const community = comRes.rows[0];

  const membership = await getCommunityMembership(id, req.user.id);
  if (!membership && community.visibility === 'private') {
    throw forbidden('You must join this private community to view its contents');
  }

  const staff = membership && isCommunityStaff(membership.role);

  const [postsRes, msgsRes, membersRes, requestsRes] = await Promise.all([
    query(
      `SELECT cp.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
              p.avatar_key AS author_avatar_key
       FROM community_posts cp
       JOIN users u ON u.id = cp.author_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE cp.community_id = $1 AND cp.is_removed = FALSE
       ORDER BY cp.is_pinned DESC, cp.created_at DESC`,
      [id]
    ),
    membership
      ? query(
          `SELECT cm.*, u.full_name AS sender_name, u.username AS sender_username, u.is_teacher AS sender_is_teacher
           FROM community_messages cm
           JOIN users u ON u.id = cm.sender_id
           WHERE cm.community_id = $1 AND cm.is_deleted = FALSE
           ORDER BY cm.created_at ASC
           LIMIT 100`,
          [id]
        )
      : Promise.resolve({ rows: [] }),
    query(
      `SELECT cm.*, u.full_name, u.username, u.is_teacher, p.avatar_key, p.college
       FROM community_members cm
       JOIN users u ON u.id = cm.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE cm.community_id = $1
       ORDER BY CASE cm.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 WHEN 'moderator' THEN 3 ELSE 4 END, cm.joined_at ASC`,
      [id]
    ),
    staff
      ? query(
          `SELECT r.*, u.full_name, u.username, p.college
           FROM community_join_requests r
           JOIN users u ON u.id = r.user_id
           LEFT JOIN user_profiles p ON p.user_id = u.id
           WHERE r.community_id = $1 AND r.status = 'pending'`,
          [id]
        )
      : Promise.resolve({ rows: [] }),
  ]);

  res.json({
    community,
    membership,
    posts: postsRes.rows,
    messages: msgsRes.rows,
    members: membersRes.rows,
    joinRequests: requestsRes.rows,
  });
});

export const joinCommunity = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const comRes = await query('SELECT * FROM communities WHERE id = $1', [id]);
  if (comRes.rowCount === 0) throw notFound('Community not found');
  const community = comRes.rows[0];

  const existing = await getCommunityMembership(id, req.user.id);
  if (existing) return res.json({ status: 'member' });

  if (community.visibility === 'public') {
    await query(
      `INSERT INTO community_members (community_id, user_id, role) VALUES ($1, $2, 'member')`,
      [id, req.user.id]
    );
    return res.json({ status: 'joined' });
  }

  await query(
    `INSERT INTO community_join_requests (community_id, user_id, status)
     VALUES ($1, $2, 'pending')
     ON CONFLICT (community_id, user_id) DO UPDATE SET status = 'pending', updated_at = NOW()`,
    [id, req.user.id]
  );

  await createNotification({
    userId: community.owner_id,
    actorId: req.user.id,
    type: 'community_request',
    title: `${req.user.fullName} requested to join ${community.name}`,
    link: `/classroom?community=${id}`,
    preferenceKey: 'communities',
  });

  return res.json({ status: 'requested' });
});

export const leaveCommunity = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getCommunityMembership(id, req.user.id);
  if (!mem) throw notFound('Not a member of this community');
  if (mem.role === 'owner') throw badRequest('Community owner cannot leave without transferring ownership');

  await query('DELETE FROM community_members WHERE community_id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  res.json({ left: true });
});

export const updateCommunity = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getCommunityMembership(id, req.user.id);
  if (!mem || !['owner', 'admin'].includes(mem.role)) {
    throw forbidden('Only community owners and admins can edit community settings');
  }

  const data = req.validatedBody;
  const updated = await query(
    `UPDATE communities
     SET name = COALESCE($1, name),
         description = COALESCE($2, description),
         category = COALESCE($3, category),
         visibility = COALESCE($4, visibility),
         rules = COALESCE($5, rules),
         only_staff_can_post = COALESCE($6, only_staff_can_post),
         updated_at = NOW()
     WHERE id = $7
     RETURNING *`,
    [
      data.name ?? null,
      data.description ?? null,
      data.category ?? null,
      data.visibility ?? null,
      data.rules ?? null,
      data.onlyStaffCanPost ?? null,
      id,
    ]
  );
  res.json({ community: updated.rows[0] });
});

export const deleteCommunity = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM communities WHERE id = $1', [id]);
  if (existingRes.rowCount === 0) throw notFound('Community not found');
  const community = existingRes.rows[0];

  if (community.owner_id !== req.user.id && !req.user.roles?.includes('platform_admin')) {
    throw forbidden('Only the community creator can delete this community');
  }

  const [postsRes, msgsRes] = await Promise.all([
    query('SELECT attachments FROM community_posts WHERE community_id = $1', [id]),
    query('SELECT attachments FROM community_messages WHERE community_id = $1', [id]),
  ]);

  const fileKeys = [
    community.cover_key,
    ...extractAttachmentFileKeys(postsRes.rows, ['attachments']),
    ...extractAttachmentFileKeys(msgsRes.rows, ['attachments']),
  ];
  await cleanupStoredFiles(fileKeys);

  await query('DELETE FROM communities WHERE id = $1', [id]);
  res.json({ deleted: true, id });
});

export const reviewCommunityRequest = asyncHandler(async (req, res) => {
  const { id, reqId } = req.params;
  const decision = req.body?.decision;
  if (!['approved', 'rejected'].includes(decision)) throw badRequest('Invalid decision');

  const actor = await getCommunityMembership(id, req.user.id);
  if (!actor || !isCommunityStaff(actor.role)) {
    throw forbidden('Only community staff can review join requests');
  }

  const r = await query(
    'SELECT * FROM community_join_requests WHERE id = $1 AND community_id = $2',
    [reqId, id]
  );
  if (r.rowCount === 0) throw notFound('Join request not found');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE community_join_requests SET status = $1, reviewed_by = $2, updated_at = NOW() WHERE id = $3`,
      [decision, req.user.id, reqId]
    );
    if (decision === 'approved') {
      await client.query(
        `INSERT INTO community_members (community_id, user_id, role)
         VALUES ($1, $2, 'member')
         ON CONFLICT (community_id, user_id) DO NOTHING`,
        [id, r.rows[0].user_id]
      );
    }
  });

  res.json({ decision });
});

export const manageCommunityMember = asyncHandler(async (req, res) => {
  const { id, userId } = req.params;
  const { role, isMuted, remove, reason = '' } = req.body || {};

  const actor = await getCommunityMembership(id, req.user.id);
  if (!actor || !isCommunityStaff(actor.role)) {
    throw forbidden('Only community staff can moderate members');
  }

  const target = await getCommunityMembership(id, userId);
  if (!target) throw notFound('Community member not found');
  if (target.role === 'owner') throw forbidden('Cannot moderate community owner');

  if (role && !['owner', 'admin'].includes(actor.role)) {
    throw forbidden('Only owners and admins can promote or demote members');
  }
  if (role && !['admin', 'moderator', 'member'].includes(role)) {
    throw badRequest('Invalid community role');
  }

  if (remove) {
    await query('DELETE FROM community_members WHERE community_id = $1 AND user_id = $2', [id, userId]);
    await query(
      `INSERT INTO community_moderation_actions (community_id, actor_id, target_user_id, action_type, reason)
       VALUES ($1, $2, $3, 'remove_member', $4)`,
      [id, req.user.id, userId, reason]
    );
    return res.json({ removed: true });
  }

  await query(
    `UPDATE community_members
     SET role = COALESCE($1, role),
         is_muted = COALESCE($2, is_muted)
     WHERE community_id = $3 AND user_id = $4`,
    [role ?? null, typeof isMuted === 'boolean' ? isMuted : null, id, userId]
  );

  await query(
    `INSERT INTO community_moderation_actions (community_id, actor_id, target_user_id, action_type, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, req.user.id, userId, role ? `role:${role}` : `muted:${Boolean(isMuted)}`, reason]
  );

  return res.json({ updated: true });
});

export const createCommunityPost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getCommunityMembership(id, req.user.id);
  if (!mem) throw forbidden('Join this community to post');
  if (mem.is_muted) throw forbidden('You are muted in this community');

  const comRes = await query('SELECT name, only_staff_can_post FROM communities WHERE id = $1', [id]);
  if (comRes.rows[0]?.only_staff_can_post && !isCommunityStaff(mem.role)) {
    throw forbidden('Only community owners, admins, and moderators can post');
  }

  const data = req.validatedBody;
  if (data.postKind === 'announcement' && !isCommunityStaff(mem.role)) {
    throw forbidden('Only community staff can publish announcements');
  }

  const inserted = await query(
    `INSERT INTO community_posts (community_id, author_id, title, content, post_kind, attachments, is_pinned)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     RETURNING *`,
    [
      id,
      req.user.id,
      data.title,
      data.content,
      data.postKind,
      JSON.stringify(data.attachments || []),
      isCommunityStaff(mem.role) ? data.isPinned : false,
    ]
  );

  res.status(201).json({
    post: {
      ...inserted.rows[0],
      author_name: req.user.fullName,
      author_username: req.user.username,
      author_is_teacher: req.user.isTeacher,
    },
  });
});

export const moderateCommunityPost = asyncHandler(async (req, res) => {
  const { id, postId } = req.params;
  const { isPinned, remove } = req.body || {};

  const mem = await getCommunityMembership(id, req.user.id);
  if (!mem) throw forbidden('Not a community member');

  const postRes = await query('SELECT * FROM community_posts WHERE id = $1 AND community_id = $2', [
    postId,
    id,
  ]);
  if (postRes.rowCount === 0) throw notFound('Community post not found');
  const post = postRes.rows[0];

  const isStaff = isCommunityStaff(mem.role);
  if (remove) {
    if (!isStaff && post.author_id !== req.user.id) {
      throw forbidden('You cannot remove this post');
    }
    await query('UPDATE community_posts SET is_removed = TRUE WHERE id = $1', [postId]);
    if (isStaff) {
      await query(
        `INSERT INTO community_moderation_actions (community_id, actor_id, target_user_id, action_type, reason)
         VALUES ($1, $2, $3, 'remove_post', 'Moderation action')`,
        [id, req.user.id, post.author_id]
      );
    }
    return res.json({ removed: true });
  }

  if (typeof isPinned === 'boolean') {
    if (!isStaff) throw forbidden('Only staff can pin posts');
    await query('UPDATE community_posts SET is_pinned = $1 WHERE id = $2', [isPinned, postId]);
    return res.json({ isPinned });
  }

  return res.json({ ok: true });
});

export const postCommunityMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getCommunityMembership(id, req.user.id);
  if (!mem) throw forbidden('Join this community to send messages');
  if (mem.is_muted) throw forbidden('You are muted in this community');

  const { content, attachments } = req.validatedBody;
  if (!content && attachments.length === 0) {
    throw badRequest('Message text or attachment is required');
  }

  const inserted = await query(
    `INSERT INTO community_messages (community_id, sender_id, content, attachments)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING *`,
    [id, req.user.id, content, JSON.stringify(attachments)]
  );

  res.status(201).json({
    message: {
      ...inserted.rows[0],
      sender_name: req.user.fullName,
      sender_username: req.user.username,
      sender_is_teacher: req.user.isTeacher,
    },
  });
});
