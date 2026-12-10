import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { asyncHandler, badRequest, forbidden, notFound } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';
import { fetchFullUserPayload } from './authController.js';
import { saveDownloadedNoteAndIndex } from '../services/downloadService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  bio: z.string().trim().max(500).optional(),
  avatarKey: z.string().trim().max(300).nullable().optional(),
  coverKey: z.string().trim().max(300).nullable().optional(),
  college: z.string().trim().max(180).optional(),
  university: z.string().trim().max(180).optional(),
  course: z.string().trim().max(120).optional(),
  branch: z.string().trim().max(120).optional(),
  semester: z.string().trim().max(40).optional(),
  profession: z.string().trim().max(160).optional(),
  certifications: z
    .array(
      z.object({
        id: z.string().trim().max(80).optional(),
        title: z.string().trim().min(1).max(160),
        issuer: z.string().trim().max(160).optional().default(''),
        issueDate: z.string().trim().max(40).optional().default(''),
        credentialUrl: z.string().trim().max(500).optional().default(''),
      })
    )
    .max(30)
    .optional(),
  privacySettings: z
    .object({
      profileVisibility: z.enum(['public', 'private', 'followers']).optional(),
      allowMessagesFrom: z.enum(['everyone', 'followers', 'nobody']).optional(),
      showOnlineStatus: z.boolean().optional(),
      showActivity: z.boolean().optional(),
    })
    .optional(),
  notificationSettings: z
    .object({
      follows: z.boolean().optional(),
      likes: z.boolean().optional(),
      comments: z.boolean().optional(),
      messages: z.boolean().optional(),
      classrooms: z.boolean().optional(),
      communities: z.boolean().optional(),
      assignments: z.boolean().optional(),
    })
    .optional(),
});

export const recordDownloadSchema = z.object({
  sourceKind: z.enum(['post', 'classroom_material', 'chat_attachment']).default('classroom_material'),
  sourceId: z.string().uuid().optional().nullable(),
  postId: z.string().uuid().optional().nullable(),
  mediaId: z.string().uuid().optional().nullable(),
  classroomId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(1).max(255),
  fileKey: z.string().trim().min(1).max(500),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(120).optional().default('application/pdf'),
  mediaType: z.enum(['image', 'pdf', 'doc']).optional().default('pdf'),
  fileSize: z.number().int().nonnegative().optional().default(0),
  subject: z.string().trim().max(120).optional().default(''),
  fallbackText: z.string().trim().max(50000).optional().default(''),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

async function resolveUserId(idOrUsername) {
  if (UUID_REGEX.test(idOrUsername)) return idOrUsername;
  const res = await query('SELECT id FROM users WHERE LOWER(username) = $1', [
    idOrUsername.toLowerCase(),
  ]);
  if (res.rowCount === 0) return null;
  return res.rows[0].id;
}

export const getMyProfile = asyncHandler(async (req, res) => {
  const [user, followersRes, followingRes, postsRes] = await Promise.all([
    fetchFullUserPayload(req.user.id),
    query('SELECT COUNT(*)::int AS cnt FROM follows WHERE following_id = $1', [req.user.id]),
    query('SELECT COUNT(*)::int FROM follows WHERE follower_id = $1', [req.user.id]),
    query('SELECT COUNT(*)::int FROM posts WHERE author_id = $1 AND is_removed = FALSE', [req.user.id]),
  ]);
  res.json({
    user: {
      ...user,
      followers_count: Number(followersRes.rows[0]?.cnt ?? followersRes.rows[0]?.count ?? 0),
      following_count: Number(followingRes.rows[0]?.count ?? 0),
      posts_count: Number(postsRes.rows[0]?.count ?? 0),
    },
  });
});

export const updateMyProfile = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const current = await fetchFullUserPayload(req.user.id);

  await withTransaction(async (client) => {
    if (data.fullName !== undefined) {
      await client.query('UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2', [
        data.fullName,
        req.user.id,
      ]);
    }

    const nextPrivacy = data.privacySettings
      ? { ...(current.privacySettings || {}), ...data.privacySettings }
      : current.privacySettings;
    const nextNotifications = data.notificationSettings
      ? { ...(current.notificationSettings || {}), ...data.notificationSettings }
      : current.notificationSettings;

    await client.query(
      `UPDATE user_profiles
       SET bio = COALESCE($1, bio),
           avatar_key = CASE WHEN $2::boolean THEN $3 ELSE avatar_key END,
           cover_key = CASE WHEN $4::boolean THEN $5 ELSE cover_key END,
           college = COALESCE($6, college),
           university = COALESCE($7, university),
           course = COALESCE($8, course),
           branch = COALESCE($9, branch),
           semester = COALESCE($10, semester),
           profession = COALESCE($11, profession),
           certifications = COALESCE($12::jsonb, certifications),
           privacy_settings = $13::jsonb,
           notification_settings = $14::jsonb,
           updated_at = NOW()
       WHERE user_id = $15`,
      [
        data.bio ?? null,
        data.avatarKey !== undefined,
        data.avatarKey ?? null,
        data.coverKey !== undefined,
        data.coverKey ?? null,
        data.college ?? null,
        data.university ?? null,
        data.course ?? null,
        data.branch ?? null,
        data.semester ?? null,
        data.profession ?? null,
        data.certifications ? JSON.stringify(data.certifications) : null,
        JSON.stringify(nextPrivacy || {}),
        JSON.stringify(nextNotifications || {}),
        req.user.id,
      ]
    );
  });

  const updated = await fetchFullUserPayload(req.user.id);
  res.json({ user: updated });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.validatedBody;
  const resUser = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const valid = await bcrypt.compare(currentPassword, resUser.rows[0].password_hash);
  if (!valid) {
    throw badRequest('Current password is incorrect', 'INVALID_PASSWORD');
  }
  const rounds = env.nodeEnv === 'test' ? 6 : 12;
  const nextHash = await bcrypt.hash(newPassword, rounds);
  await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
    nextHash,
    req.user.id,
  ]);
  res.json({ updated: true });
});

export const getUserProfile = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');

  if (req.user) {
    const blocked = await query(
      `SELECT 1 FROM blocked_users
       WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
      [req.user.id, targetId]
    );
    if (blocked.rowCount > 0) {
      throw forbidden('Profile is unavailable due to block settings', 'BLOCKED_USER');
    }
  }

  const userRes = await query(
    `SELECT u.id, u.full_name, u.username, u.is_teacher, u.teacher_verified_at, u.created_at, u.last_active_at,
            p.bio, p.avatar_key, p.cover_key, p.college, p.university, p.course, p.branch, p.semester,
            p.profession, p.certifications, p.privacy_settings
     FROM users u
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = $1 AND u.is_active = TRUE`,
    [targetId]
  );
  if (userRes.rowCount === 0) throw notFound('User not found', 'USER_NOT_FOUND');

  const [followersRes, followingRes, postsRes] = await Promise.all([
    query('SELECT COUNT(*)::int AS cnt FROM follows WHERE following_id = $1', [targetId]),
    query('SELECT COUNT(*)::int AS cnt FROM follows WHERE follower_id = $1', [targetId]),
    query(
      "SELECT COUNT(*)::int AS cnt FROM posts WHERE author_id = $1 AND is_removed = FALSE AND visibility = 'public'",
      [targetId]
    ),
  ]);

  const row = {
    ...userRes.rows[0],
    followers_count: Number(followersRes.rows[0]?.cnt ?? 0),
    following_count: Number(followingRes.rows[0]?.cnt ?? 0),
    posts_count: Number(postsRes.rows[0]?.cnt ?? 0),
  };
  let isFollowing = false;
  if (req.user && req.user.id !== targetId) {
    const followCheck = await query(
      'SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2',
      [req.user.id, targetId]
    );
    isFollowing = followCheck.rowCount > 0;
  }

  const profileVisibility = row.privacy_settings?.profileVisibility || 'public';
  const isPrivateToViewer =
    req.user?.id !== targetId &&
    (profileVisibility === 'private' || (profileVisibility === 'followers' && !isFollowing));

  const classroomsRes = isPrivateToViewer
    ? { rows: [] }
    : await query(
        `SELECT c.id, c.name, c.subject, c.course, c.semester
         FROM classrooms c
         JOIN classroom_members cm ON cm.classroom_id = c.id
         WHERE cm.user_id = $1 AND c.visibility = 'public' AND c.is_archived = FALSE
         LIMIT 6`,
        [targetId]
      );

  const communitiesRes = isPrivateToViewer
    ? { rows: [] }
    : await query(
        `SELECT com.id, com.name, com.slug, com.category
         FROM communities com
         JOIN community_members cm ON cm.community_id = com.id
         WHERE cm.user_id = $1 AND com.visibility = 'public'
         LIMIT 6`,
        [targetId]
      );

  res.json({
    profile: {
      id: row.id,
      fullName: row.full_name,
      username: row.username,
      isTeacher: row.is_teacher,
      teacherVerifiedAt: row.teacher_verified_at,
      bio: isPrivateToViewer ? '' : row.bio || '',
      avatarKey: row.avatar_key,
      coverKey: isPrivateToViewer ? null : row.cover_key,
      college: isPrivateToViewer ? '' : row.college || '',
      university: isPrivateToViewer ? '' : row.university || '',
      course: isPrivateToViewer ? '' : row.course || '',
      branch: isPrivateToViewer ? '' : row.branch || '',
      semester: isPrivateToViewer ? '' : row.semester || '',
      profession: isPrivateToViewer ? '' : row.profession || '',
      certifications: isPrivateToViewer ? [] : Array.isArray(row.certifications) ? row.certifications : [],
      profileVisibility,
      followersCount: row.followers_count,
      followingCount: row.following_count,
      postsCount: isPrivateToViewer ? 0 : row.posts_count,
      isFollowing,
      isPrivateToViewer,
      joinedAt: row.created_at,
      lastActiveAt: row.privacy_settings?.showOnlineStatus !== false ? row.last_active_at : null,
      publicClassrooms: classroomsRes.rows,
      publicCommunities: communitiesRes.rows,
    },
  });
});

export const followUser = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');
  if (targetId === req.user.id) {
    throw badRequest('You cannot follow yourself', 'SELF_FOLLOW');
  }

  const blocked = await query(
    `SELECT 1 FROM blocked_users
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
    [req.user.id, targetId]
  );
  if (blocked.rowCount > 0) {
    throw forbidden('Cannot follow due to block settings', 'BLOCKED_USER');
  }

  const inserted = await query(
    `INSERT INTO follows (follower_id, following_id)
     VALUES ($1, $2)
     ON CONFLICT (follower_id, following_id) DO NOTHING
     RETURNING id`,
    [req.user.id, targetId]
  );

  if (inserted.rowCount > 0) {
    await createNotification({
      userId: targetId,
      actorId: req.user.id,
      type: 'follow',
      title: `${req.user.fullName} started following you`,
      link: `/profile/${req.user.username}`,
      preferenceKey: 'follows',
    });
  }

  res.json({ following: true });
});

export const unfollowUser = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');
  await query('DELETE FROM follows WHERE follower_id = $1 AND following_id = $2', [
    req.user.id,
    targetId,
  ]);
  res.json({ following: false });
});

export const getFollowers = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');

  if (req.user?.id !== targetId) {
    const profRes = await query('SELECT privacy_settings FROM user_profiles WHERE user_id = $1', [targetId]);
    const vis = profRes.rows[0]?.privacy_settings?.profileVisibility || 'public';
    if (vis === 'private') {
      return res.json({ users: [], isPrivate: true });
    }
  }

  const rows = await query(
    `SELECT u.id, u.full_name, u.username, u.is_teacher, p.avatar_key, p.college, p.course
     FROM follows f
     JOIN users u ON u.id = f.follower_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE f.following_id = $1 AND u.is_active = TRUE
     ORDER BY f.created_at DESC`,
    [targetId]
  );
  res.json({ users: rows.rows });
});

export const getFollowing = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');

  if (req.user?.id !== targetId) {
    const profRes = await query('SELECT privacy_settings FROM user_profiles WHERE user_id = $1', [targetId]);
    const vis = profRes.rows[0]?.privacy_settings?.profileVisibility || 'public';
    if (vis === 'private') {
      return res.json({ users: [], isPrivate: true });
    }
  }

  const rows = await query(
    `SELECT u.id, u.full_name, u.username, u.is_teacher, p.avatar_key, p.college, p.course
     FROM follows f
     JOIN users u ON u.id = f.following_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE f.follower_id = $1 AND u.is_active = TRUE
     ORDER BY f.created_at DESC`,
    [targetId]
  );
  res.json({ users: rows.rows });
});

export const getSuggestedUsers = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT u.id, u.full_name, u.username, u.is_teacher, p.avatar_key, p.college, p.course, p.semester
     FROM users u
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id <> $1
       AND u.is_active = TRUE
       AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.following_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))
     ORDER BY u.is_teacher DESC, u.last_active_at DESC
     LIMIT 8`,
    [req.user.id]
  );
  res.json({ users: rows.rows });
});

export const blockUser = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');
  if (targetId === req.user.id) throw badRequest('Cannot block yourself');

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO blocked_users (blocker_id, blocked_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
      [req.user.id, targetId, String(req.body?.reason || '').slice(0, 200)]
    );
    await client.query(
      `DELETE FROM follows
       WHERE (follower_id = $1 AND following_id = $2) OR (follower_id = $2 AND following_id = $1)`,
      [req.user.id, targetId]
    );
  });

  res.json({ blocked: true });
});

export const unblockUser = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');
  await query('DELETE FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2', [
    req.user.id,
    targetId,
  ]);
  res.json({ blocked: false });
});

export const getBlockedUsers = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT u.id, u.full_name, u.username, p.avatar_key, b.created_at
     FROM blocked_users b
     JOIN users u ON u.id = b.blocked_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE b.blocker_id = $1
     ORDER BY b.created_at DESC`,
    [req.user.id]
  );
  res.json({ users: rows.rows });
});

export const getSavedPosts = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT p.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
            up.avatar_key AS author_avatar_key, up.college AS author_college
     FROM bookmarks b
     JOIN posts p ON p.id = b.post_id
     JOIN users u ON u.id = p.author_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE b.user_id = $1 AND p.is_removed = FALSE
       AND (p.visibility = 'public' OR p.author_id = $1)
     ORDER BY b.created_at DESC`,
    [req.user.id]
  );

  const posts = await Promise.all(
    rows.rows.map(async (post) => {
      const media = await query(
        'SELECT * FROM post_media WHERE post_id = $1 ORDER BY display_order ASC',
        [post.id]
      );
      return { ...post, media: media.rows, isBookmarked: true };
    })
  );

  res.json({ posts });
});

export const getUserPosts = asyncHandler(async (req, res) => {
  const targetId = await resolveUserId(req.params.id);
  if (!targetId) throw notFound('User not found', 'USER_NOT_FOUND');

  const isOwner = req.user?.id === targetId;
  let isFollower = false;
  if (req.user && !isOwner) {
    const f = await query('SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2', [
      req.user.id,
      targetId,
    ]);
    isFollower = f.rowCount > 0;
  }

  if (!isOwner) {
    const profRes = await query('SELECT privacy_settings FROM user_profiles WHERE user_id = $1', [targetId]);
    const vis = profRes.rows[0]?.privacy_settings?.profileVisibility || 'public';
    if (vis === 'private' || (vis === 'followers' && !isFollower)) {
      return res.json({ posts: [], isPrivate: true });
    }
  }

  const rows = await query(
    `SELECT p.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
            up.avatar_key AS author_avatar_key, up.college AS author_college
     FROM posts p
     JOIN users u ON u.id = p.author_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE p.author_id = $1 AND p.is_removed = FALSE
       AND (
         $2::boolean = TRUE
         OR p.visibility = 'public'
         OR ($3::boolean = TRUE AND p.visibility = 'followers')
       )
     ORDER BY p.created_at DESC`,
    [targetId, isOwner, isFollower]
  );

  const posts = await Promise.all(
    rows.rows.map(async (post) => {
      const media = await query(
        'SELECT * FROM post_media WHERE post_id = $1 ORDER BY display_order ASC',
        [post.id]
      );
      return { ...post, media: media.rows };
    })
  );

  res.json({ posts });
});

export const listDownloadedNotes = asyncHandler(async (req, res) => {
  const mediaType = req.query.mediaType ? String(req.query.mediaType) : null;
  const rows = mediaType
    ? await query(
        `SELECT id, source_kind, source_id, post_id, media_id, classroom_id, title, file_key,
                file_name, mime_type, media_type, file_size, subject, ai_indexed, downloaded_at
         FROM downloaded_notes
         WHERE user_id = $1 AND media_type = $2
         ORDER BY downloaded_at DESC
         LIMIT 100`,
        [req.user.id, mediaType]
      )
    : await query(
        `SELECT id, source_kind, source_id, post_id, media_id, classroom_id, title, file_key,
                file_name, mime_type, media_type, file_size, subject, ai_indexed, downloaded_at
         FROM downloaded_notes
         WHERE user_id = $1
         ORDER BY downloaded_at DESC
         LIMIT 100`,
        [req.user.id]
      );

  res.json({ downloads: rows.rows });
});

export const recordDownloadedNote = asyncHandler(async (req, res) => {
  const data = req.validatedBody;

  if (data.sourceKind === 'classroom_material' && data.classroomId) {
    const mem = await query(
      'SELECT role FROM classroom_members WHERE classroom_id = $1 AND user_id = $2',
      [data.classroomId, req.user.id]
    );
    if (mem.rowCount === 0) {
      throw forbidden('You must be a member of this classroom to download its materials');
    }
    if (data.sourceId) {
      const matRes = await query(
        'SELECT is_teacher_only FROM classroom_materials WHERE id = $1 AND classroom_id = $2',
        [data.sourceId, data.classroomId]
      );
      if (
        matRes.rowCount > 0 &&
        matRes.rows[0].is_teacher_only &&
        !['owner', 'admin'].includes(mem.rows[0].role)
      ) {
        throw forbidden('Teacher-only materials cannot be downloaded by students');
      }
    }
  } else if (data.sourceKind === 'chat_attachment' && data.sourceId) {
    const mem = await query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [data.sourceId, req.user.id]
    );
    if (mem.rowCount === 0) {
      throw forbidden('You are not a member of this conversation');
    }
  }

  const saved = await saveDownloadedNoteAndIndex({
    userId: req.user.id,
    ...data,
  });

  res.status(201).json({ download: saved });
});

export const deleteDownloadedNote = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const del = await query(
    'DELETE FROM downloaded_notes WHERE id = $1 AND user_id = $2 RETURNING id',
    [id, req.user.id]
  );
  if (del.rowCount === 0) throw notFound('Downloaded note not found');
  await query(
    `DELETE FROM note_chunks WHERE owner_id = $1 AND source_type = 'user_document' AND source_id = $2`,
    [req.user.id, id]
  );
  res.json({ deleted: true });
});
