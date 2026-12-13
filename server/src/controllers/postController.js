import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { asyncHandler, badRequest, forbidden, notFound } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';
import { buildFileAccessUrl, deleteStoredFileByKey, getStoredFileMeta } from '../storage/pgStorageService.js';
import { saveDownloadedNoteAndIndex } from '../services/downloadService.js';

const mediaItemSchema = z.object({
  objectId: z.string().uuid().optional().nullable(),
  fileKey: z.string().min(1).max(350),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(3).max(120),
  mediaType: z.enum(['image', 'pdf', 'doc']),
  fileSize: z.number().int().nonnegative().optional().default(0),
  displayOrder: z.number().int().nonnegative().optional(),
});

export const createPostSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).optional().default(''),
  postType: z.enum([
    'handwritten_notes',
    'pdf_notes',
    'doc_notes',
    'question_paper',
    'assignment_solution',
    'educational_image',
    'study_resource',
    'revision_material',
    'multi_photo_notes',
    'mixed_post',
  ]),
  coverKey: z.string().max(350).optional().nullable(),
  university: z.string().trim().max(180).optional().default(''),
  college: z.string().trim().max(180).optional().default(''),
  course: z.string().trim().max(120).optional().default(''),
  branch: z.string().trim().max(120).optional().default(''),
  semester: z.string().trim().max(40).optional().default(''),
  subject: z.string().trim().max(120).optional().default(''),
  hashtags: z.array(z.string().trim().max(50)).max(20).optional().default([]),
  visibility: z.enum(['public', 'private', 'followers']).optional().default('public'),
  media: z.array(mediaItemSchema).max(30).optional().default([]),
});

export const updatePostSchema = createPostSchema.partial();

export const commentSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  parentCommentId: z.string().uuid().optional().nullable(),
});

export const reportPostSchema = z.object({
  reason: z.enum([
    'copyright_violation',
    'spam',
    'inappropriate_content',
    'fake_notes',
    'harassment',
    'misleading_material',
  ]),
  details: z.string().trim().max(1000).optional().default(''),
});

async function hydratePosts(posts, viewerId) {
  if (posts.length === 0) return [];
  const postIds = posts.map((p) => p.id);
  const postPlaceholders = postIds.map((_, i) => `$${i + 1}`).join(', ');

  const mediaRes = await query(
    `SELECT * FROM post_media WHERE post_id IN (${postPlaceholders}) ORDER BY display_order ASC, created_at ASC`,
    postIds
  );

  let likedSet = new Set();
  let bookmarkedSet = new Set();
  let followingSet = new Set();

  if (viewerId) {
    const viewerPostPlaceholders = postIds.map((_, i) => `$${i + 2}`).join(', ');
    const likesRes = await query(
      `SELECT post_id FROM post_likes WHERE user_id = $1 AND post_id IN (${viewerPostPlaceholders})`,
      [viewerId, ...postIds]
    );
    likedSet = new Set(likesRes.rows.map((r) => r.post_id));

    const bmRes = await query(
      `SELECT post_id FROM bookmarks WHERE user_id = $1 AND post_id IN (${viewerPostPlaceholders})`,
      [viewerId, ...postIds]
    );
    bookmarkedSet = new Set(bmRes.rows.map((r) => r.post_id));

    const authorIds = [...new Set(posts.map((p) => p.author_id))];
    const authorPlaceholders = authorIds.map((_, i) => `$${i + 2}`).join(', ');
    const folRes = await query(
      `SELECT following_id FROM follows WHERE follower_id = $1 AND following_id IN (${authorPlaceholders})`,
      [viewerId, ...authorIds]
    );
    followingSet = new Set(folRes.rows.map((r) => r.following_id));
  }

  const mediaByPost = new Map();
  for (const m of mediaRes.rows) {
    if (!mediaByPost.has(m.post_id)) mediaByPost.set(m.post_id, []);
    mediaByPost.get(m.post_id).push(m);
  }

  return posts.map((p) => ({
    ...p,
    hashtags: Array.isArray(p.hashtags) ? p.hashtags : [],
    media: mediaByPost.get(p.id) || [],
    isLiked: likedSet.has(p.id),
    isBookmarked: bookmarkedSet.has(p.id),
    isFollowingAuthor: followingSet.has(p.author_id),
  }));
}

function canViewPost(post, viewerId, isFollowingAuthor) {
  if (post.is_removed) return false;
  if (post.visibility === 'public') return true;
  if (!viewerId) return false;
  if (post.author_id === viewerId) return true;
  if (post.visibility === 'followers' && isFollowingAuthor) return true;
  return false;
}

export const listPosts = asyncHandler(async (req, res) => {
  const viewerId = req.user?.id || null;
  const {
    university,
    college,
    course,
    branch,
    semester,
    subject,
    postType,
    mediaType,
    hashtag,
    q,
    sort = 'latest',
    followingOnly,
    limit = '20',
    offset = '0',
  } = req.query;

  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const off = Math.max(Number(offset) || 0, 0);

  const conditions = ['p.is_removed = FALSE'];
  const params = [];
  let idx = 1;

  if (viewerId) {
    const [folRes, blkRes] = await Promise.all([
      query('SELECT following_id FROM follows WHERE follower_id = $1', [viewerId]),
      query('SELECT blocker_id, blocked_id FROM blocked_users WHERE blocker_id = $1 OR blocked_id = $1', [
        viewerId,
      ]),
    ]);
    const followingIds = folRes.rows.map((r) => r.following_id);
    const blockedIds = blkRes.rows.map((r) => (r.blocker_id === viewerId ? r.blocked_id : r.blocker_id));

    if (followingIds.length > 0) {
      const fPh = followingIds.map((_, i) => `$${idx + 1 + i}`).join(', ');
      conditions.push(
        `(p.visibility = 'public' OR p.author_id = $${idx} OR (p.visibility = 'followers' AND p.author_id IN (${fPh})))`
      );
      params.push(viewerId, ...followingIds);
      idx += 1 + followingIds.length;
    } else {
      conditions.push(`(p.visibility = 'public' OR p.author_id = $${idx})`);
      params.push(viewerId);
      idx += 1;
    }

    if (blockedIds.length > 0) {
      const bPh = blockedIds.map((_, i) => `$${idx + i}`).join(', ');
      conditions.push(`p.author_id NOT IN (${bPh})`);
      params.push(...blockedIds);
      idx += blockedIds.length;
    }

    if (followingOnly === 'true') {
      if (followingIds.length === 0) {
        return res.json({ posts: [] });
      }
      const fPh = followingIds.map((_, i) => `$${idx + i}`).join(', ');
      conditions.push(`p.author_id IN (${fPh})`);
      params.push(...followingIds);
      idx += followingIds.length;
    }
  } else {
    conditions.push(`p.visibility = 'public'`);
  }

  const addLikeFilter = (column, val) => {
    if (!val) return;
    conditions.push(`LOWER(${column}) LIKE $${idx}`);
    params.push(`%${String(val).trim().toLowerCase()}%`);
    idx += 1;
  };

  addLikeFilter('p.university', university);
  addLikeFilter('p.college', college);
  addLikeFilter('p.course', course);
  addLikeFilter('p.branch', branch);
  addLikeFilter('p.semester', semester);
  addLikeFilter('p.subject', subject);

  if (postType) {
    conditions.push(`p.post_type = $${idx}`);
    params.push(String(postType));
    idx += 1;
  }

  if (mediaType) {
    conditions.push(`EXISTS (SELECT 1 FROM post_media pm WHERE pm.post_id = p.id AND pm.media_type = $${idx})`);
    params.push(String(mediaType));
    idx += 1;
  }

  if (hashtag) {
    const cleanTag = String(hashtag).replace(/^#/, '').toLowerCase();
    conditions.push(`LOWER(p.hashtags::text) LIKE $${idx}`);
    params.push(`%${cleanTag}%`);
    idx += 1;
  }

  if (q) {
    const term = `%${String(q).trim().toLowerCase()}%`;
    conditions.push(`(LOWER(p.title) LIKE $${idx} OR LOWER(p.description) LIKE $${idx} OR LOWER(p.subject) LIKE $${idx} OR LOWER(p.hashtags::text) LIKE $${idx})`);
    params.push(term);
    idx += 1;
  }

  let orderBy = 'p.created_at DESC';
  if (sort === 'most_liked') orderBy = 'p.like_count DESC, p.created_at DESC';
  else if (sort === 'most_downloaded') orderBy = 'p.download_count DESC, p.created_at DESC';
  else if (sort === 'trending') orderBy = '(p.like_count * 2 + p.comment_count * 3 + p.download_count * 2) DESC, p.created_at DESC';

  params.push(lim, off);

  const sql = `
    SELECT p.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
           up.avatar_key AS author_avatar_key, up.college AS author_college
    FROM posts p
    JOIN users u ON u.id = p.author_id
    LEFT JOIN user_profiles up ON up.user_id = u.id
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT $${idx} OFFSET $${idx + 1}
  `;

  const result = await query(sql, params);
  const posts = await hydratePosts(result.rows, viewerId);
  res.json({ posts });
});

export const getHomeHighlights = asyncHandler(async (req, res) => {
  const subjectsRes = await query(
    `SELECT subject, COUNT(*)::int AS post_count
     FROM posts
     WHERE is_removed = FALSE AND visibility = 'public' AND subject <> ''
     GROUP BY subject
     ORDER BY post_count DESC
     LIMIT 8`
  );

  const recentPosts = await query(
    `SELECT hashtags FROM posts WHERE is_removed = FALSE AND visibility = 'public' ORDER BY created_at DESC LIMIT 60`
  );
  const tagCounts = new Map();
  for (const row of recentPosts.rows) {
    const tags = Array.isArray(row.hashtags) ? row.hashtags : [];
    for (const t of tags) {
      const clean = String(t).replace(/^#/, '').toLowerCase();
      if (!clean) continue;
      tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
    }
  }
  const trendingHashtags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, count]) => ({ tag, count }));

  const activeUsersRes = await query(
    `SELECT u.id, u.full_name, u.username, u.is_teacher, u.last_active_at, p.avatar_key, p.college
     FROM users u
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.is_active = TRUE
     ORDER BY u.last_active_at DESC
     LIMIT 8`
  );

  res.json({
    popularSubjects: subjectsRes.rows,
    trendingHashtags,
    activeUsers: activeUsersRes.rows,
  });
});

export const createPost = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const cleanTags = [...new Set(data.hashtags.map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean))];

  const post = await withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO posts (
        author_id, title, description, post_type, cover_key,
        university, college, course, branch, semester, subject, hashtags, visibility
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
      RETURNING *`,
      [
        req.user.id,
        data.title,
        data.description,
        data.postType,
        data.coverKey || null,
        data.university,
        data.college,
        data.course,
        data.branch,
        data.semester,
        data.subject,
        JSON.stringify(cleanTags),
        data.visibility,
      ]
    );
    const created = inserted.rows[0];

    for (let i = 0; i < data.media.length; i += 1) {
      const m = data.media[i];
      await client.query(
        `INSERT INTO post_media (post_id, object_id, file_key, file_name, mime_type, media_type, file_size, display_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          created.id,
          m.objectId || null,
          m.fileKey,
          m.fileName,
          m.mimeType,
          m.mediaType,
          m.fileSize || 0,
          m.displayOrder ?? i,
        ]
      );
    }

    return created;
  });

  const fullRes = await query(
    `SELECT p.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
            up.avatar_key AS author_avatar_key, up.college AS author_college
     FROM posts p
     JOIN users u ON u.id = p.author_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE p.id = $1`,
    [post.id]
  );

  const [hydrated] = await hydratePosts(fullRes.rows, req.user.id);
  res.status(201).json({ post: hydrated });
});

export const getPostById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const viewerId = req.user?.id || null;

  const postRes = await query(
    `SELECT p.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
            up.avatar_key AS author_avatar_key, up.college AS author_college
     FROM posts p
     JOIN users u ON u.id = p.author_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE p.id = $1`,
    [id]
  );

  if (postRes.rowCount === 0) throw notFound('Post not found', 'POST_NOT_FOUND');
  const post = postRes.rows[0];

  let isFollowing = false;
  if (viewerId && viewerId !== post.author_id) {
    const fol = await query('SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2', [
      viewerId,
      post.author_id,
    ]);
    isFollowing = fol.rowCount > 0;
  }

  if (!canViewPost(post, viewerId, isFollowing)) {
    throw forbidden('You do not have permission to view this post', 'POST_ACCESS_DENIED');
  }

  await query('UPDATE posts SET view_count = view_count + 1 WHERE id = $1', [id]);
  await query('INSERT INTO post_views (post_id, user_id) VALUES ($1, $2)', [id, viewerId]);

  const commentsRes = await query(
    `SELECT c.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
            up.avatar_key AS author_avatar_key
     FROM comments c
     JOIN users u ON u.id = c.user_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE c.post_id = $1 AND c.is_deleted = FALSE
     ORDER BY c.created_at ASC`,
    [id]
  );

  const [hydrated] = await hydratePosts([post], viewerId);
  res.json({ post: hydrated, comments: commentsRes.rows });
});

export const updatePost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM posts WHERE id = $1 AND is_removed = FALSE', [id]);
  if (existingRes.rowCount === 0) throw notFound('Post not found');
  const existing = existingRes.rows[0];

  if (existing.author_id !== req.user.id && !req.user.roles.includes('platform_admin')) {
    throw forbidden('Only the post owner can edit this post');
  }

  const data = req.validatedBody;
  const cleanTags = data.hashtags
    ? [...new Set(data.hashtags.map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean))]
    : existing.hashtags;

  await query(
    `UPDATE posts
     SET title = COALESCE($1, title),
         description = COALESCE($2, description),
         post_type = COALESCE($3, post_type),
         university = COALESCE($4, university),
         college = COALESCE($5, college),
         course = COALESCE($6, course),
         branch = COALESCE($7, branch),
         semester = COALESCE($8, semester),
         subject = COALESCE($9, subject),
         hashtags = $10::jsonb,
         visibility = COALESCE($11, visibility),
         updated_at = NOW()
     WHERE id = $12`,
    [
      data.title ?? null,
      data.description ?? null,
      data.postType ?? null,
      data.university ?? null,
      data.college ?? null,
      data.course ?? null,
      data.branch ?? null,
      data.semester ?? null,
      data.subject ?? null,
      JSON.stringify(cleanTags),
      data.visibility ?? null,
      id,
    ]
  );

  const updated = await query('SELECT * FROM posts WHERE id = $1', [id]);
  const [hydrated] = await hydratePosts(updated.rows, req.user.id);
  res.json({ post: hydrated });
});

export const deletePost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM posts WHERE id = $1', [id]);
  if (existingRes.rowCount === 0) throw notFound('Post not found');
  const existing = existingRes.rows[0];

  if (existing.author_id !== req.user.id && !req.user.roles.includes('platform_admin')) {
    throw forbidden('You can only delete your own posts');
  }

  const mediaRes = await query('SELECT file_key FROM post_media WHERE post_id = $1', [id]);
  for (const m of mediaRes.rows) {
    await deleteStoredFileByKey(m.file_key).catch(() => {});
    await query(`UPDATE uploaded_objects SET status = 'deleted', updated_at = NOW() WHERE file_key = $1`, [
      m.file_key,
    ]).catch(() => {});
  }

  await query('DELETE FROM posts WHERE id = $1', [id]);
  res.json({ deleted: true });
});

export const toggleLike = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const postRes = await query('SELECT id, author_id, title, visibility FROM posts WHERE id = $1 AND is_removed = FALSE', [
    id,
  ]);
  if (postRes.rowCount === 0) throw notFound('Post not found');
  const post = postRes.rows[0];

  const liked = await withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT id FROM post_likes WHERE post_id = $1 AND user_id = $2',
      [id, req.user.id]
    );
    if (existing.rowCount > 0) {
      await client.query('DELETE FROM post_likes WHERE id = $1', [existing.rows[0].id]);
      await client.query(
        'UPDATE posts SET like_count = GREATEST(0, like_count - 1) WHERE id = $1',
        [id]
      );
      return false;
    }
    await client.query('INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2)', [
      id,
      req.user.id,
    ]);
    await client.query('UPDATE posts SET like_count = like_count + 1 WHERE id = $1', [id]);
    return true;
  });

  if (liked) {
    await createNotification({
      userId: post.author_id,
      actorId: req.user.id,
      type: 'like',
      title: `${req.user.fullName} liked your post`,
      body: post.title,
      link: `/feed?post=${id}`,
      preferenceKey: 'likes',
    });
  }

  const countRes = await query('SELECT like_count FROM posts WHERE id = $1', [id]);
  res.json({ liked, likeCount: countRes.rows[0].like_count });
});

export const toggleBookmark = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const postRes = await query('SELECT id FROM posts WHERE id = $1 AND is_removed = FALSE', [id]);
  if (postRes.rowCount === 0) throw notFound('Post not found');

  const existing = await query('SELECT id FROM bookmarks WHERE post_id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  if (existing.rowCount > 0) {
    await query('DELETE FROM bookmarks WHERE id = $1', [existing.rows[0].id]);
    return res.json({ bookmarked: false });
  }
  await query('INSERT INTO bookmarks (post_id, user_id) VALUES ($1, $2)', [id, req.user.id]);
  return res.json({ bookmarked: true });
});

export const addComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { content, parentCommentId } = req.validatedBody;

  const postRes = await query('SELECT id, author_id, title FROM posts WHERE id = $1 AND is_removed = FALSE', [id]);
  if (postRes.rowCount === 0) throw notFound('Post not found');
  const post = postRes.rows[0];

  let parentOwnerId = null;
  if (parentCommentId) {
    const parentRes = await query(
      'SELECT user_id FROM comments WHERE id = $1 AND post_id = $2 AND is_deleted = FALSE',
      [parentCommentId, id]
    );
    if (parentRes.rowCount === 0) throw badRequest('Parent comment not found');
    parentOwnerId = parentRes.rows[0].user_id;
  }

  const comment = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO comments (post_id, user_id, parent_comment_id, content)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [id, req.user.id, parentCommentId || null, content]
    );
    await client.query('UPDATE posts SET comment_count = comment_count + 1 WHERE id = $1', [id]);
    return ins.rows[0];
  });

  await createNotification({
    userId: post.author_id,
    actorId: req.user.id,
    type: 'comment',
    title: `${req.user.fullName} commented on "${post.title}"`,
    body: content.slice(0, 120),
    link: `/feed?post=${id}`,
    preferenceKey: 'comments',
  });

  if (parentOwnerId && parentOwnerId !== post.author_id) {
    await createNotification({
      userId: parentOwnerId,
      actorId: req.user.id,
      type: 'reply',
      title: `${req.user.fullName} replied to your comment`,
      body: content.slice(0, 120),
      link: `/feed?post=${id}`,
      preferenceKey: 'comments',
    });
  }

  res.status(201).json({
    comment: {
      ...comment,
      author_name: req.user.fullName,
      author_username: req.user.username,
      author_is_teacher: req.user.isTeacher,
    },
  });
});

export const editComment = asyncHandler(async (req, res) => {
  const { commentId } = req.params;
  const content = String(req.body?.content || '').trim();
  if (!content) throw badRequest('Comment content is required');

  const existing = await query('SELECT * FROM comments WHERE id = $1 AND is_deleted = FALSE', [
    commentId,
  ]);
  if (existing.rowCount === 0) throw notFound('Comment not found');
  if (existing.rows[0].user_id !== req.user.id) {
    throw forbidden('You can only edit your own comments');
  }

  const updated = await query(
    'UPDATE comments SET content = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
    [content, commentId]
  );
  res.json({ comment: updated.rows[0] });
});

export const deleteComment = asyncHandler(async (req, res) => {
  const { commentId } = req.params;
  const existing = await query('SELECT * FROM comments WHERE id = $1 AND is_deleted = FALSE', [
    commentId,
  ]);
  if (existing.rowCount === 0) throw notFound('Comment not found');
  const c = existing.rows[0];

  if (c.user_id !== req.user.id && !req.user.roles.includes('platform_admin')) {
    throw forbidden('You can only delete your own comments');
  }

  await withTransaction(async (client) => {
    await client.query('UPDATE comments SET is_deleted = TRUE, updated_at = NOW() WHERE id = $1', [
      commentId,
    ]);
    await client.query(
      'UPDATE posts SET comment_count = GREATEST(0, comment_count - 1) WHERE id = $1',
      [c.post_id]
    );
  });
  res.json({ deleted: true });
});

export const recordAndDownloadPost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { mediaId } = req.body || {};
  const viewerId = req.user?.id || null;

  const postRes = await query('SELECT * FROM posts WHERE id = $1 AND is_removed = FALSE', [id]);
  if (postRes.rowCount === 0) throw notFound('Post not found');
  const post = postRes.rows[0];

  let isFollowing = false;
  if (viewerId && viewerId !== post.author_id) {
    const f = await query('SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2', [
      viewerId,
      post.author_id,
    ]);
    isFollowing = f.rowCount > 0;
  }
  if (!canViewPost(post, viewerId, isFollowing)) {
    throw forbidden('You do not have permission to download resources from this post');
  }

  const mediaRes = mediaId
    ? await query('SELECT * FROM post_media WHERE id = $1 AND post_id = $2', [mediaId, id])
    : await query('SELECT * FROM post_media WHERE post_id = $1 ORDER BY display_order ASC', [id]);

  await withTransaction(async (client) => {
    await client.query('INSERT INTO downloads (post_id, media_id, user_id) VALUES ($1, $2, $3)', [
      id,
      mediaId || null,
      viewerId,
    ]);
    await client.query('UPDATE posts SET download_count = download_count + 1 WHERE id = $1', [id]);
  });

  const savedDownloads = [];
  if (viewerId) {
    const fallbackText = [post.title, post.subject, post.description].filter(Boolean).join('\n');
    for (const m of mediaRes.rows) {
      const saved = await saveDownloadedNoteAndIndex({
        userId: viewerId,
        sourceKind: 'post',
        sourceId: m.object_id || post.id,
        postId: post.id,
        mediaId: m.id,
        title: post.title || m.file_name,
        fileKey: m.file_key,
        fileName: m.file_name,
        mimeType: m.mime_type,
        mediaType: m.media_type,
        fileSize: m.file_size,
        subject: post.subject || '',
        fallbackText,
      });
      if (saved) savedDownloads.push(saved);
    }
  }

  const files = await Promise.all(
    mediaRes.rows.map(async (m) => {
      const storedMeta = await getStoredFileMeta(m.file_key);
      const targetId = storedMeta?.object_id || m.object_id || storedMeta?.id || null;
      const url = targetId
        ? buildFileAccessUrl(targetId, { userId: viewerId, asAttachment: true })
        : null;
      return {
        id: m.id,
        fileName: m.file_name,
        mimeType: m.mime_type,
        mediaType: m.media_type,
        displayOrder: m.display_order,
        downloadUrl: url,
      };
    })
  );

  const countRes = await query('SELECT download_count FROM posts WHERE id = $1', [id]);
  res.json({
    downloadCount: countRes.rows[0].download_count,
    files,
    savedDownloads,
  });
});

export const reportPost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason, details } = req.validatedBody;
  const postRes = await query('SELECT id FROM posts WHERE id = $1', [id]);
  if (postRes.rowCount === 0) throw notFound('Post not found');

  const inserted = await query(
    `INSERT INTO reports (reporter_id, target_type, target_id, reason, details)
     VALUES ($1, 'post', $2, $3, $4)
     RETURNING *`,
    [req.user.id, id, reason, details]
  );
  res.status(201).json({ report: inserted.rows[0] });
});

export const globalSearch = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const viewerId = req.user?.id || null;
  if (!q) {
    return res.json({ users: [], posts: [], subjects: [], classrooms: [], communities: [] });
  }

  const term = `%${q.toLowerCase()}%`;

  let followingIds = [];
  let myClassroomIds = [];
  let myCommunityIds = [];
  if (viewerId) {
    const [fR, cR, comR] = await Promise.all([
      query('SELECT following_id FROM follows WHERE follower_id = $1', [viewerId]),
      query('SELECT classroom_id FROM classroom_members WHERE user_id = $1', [viewerId]),
      query('SELECT community_id FROM community_members WHERE user_id = $1', [viewerId]),
    ]);
    followingIds = fR.rows.map((r) => r.following_id);
    myClassroomIds = cR.rows.map((r) => r.classroom_id);
    myCommunityIds = comR.rows.map((r) => r.community_id);
  }

  const usersRes = await query(
    `SELECT u.id, u.full_name, u.username, u.is_teacher, p.avatar_key, p.college, p.course
     FROM users u
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.is_active = TRUE
       AND (LOWER(u.full_name) LIKE $1 OR LOWER(u.username) LIKE $1 OR LOWER(p.college) LIKE $1)
     LIMIT 10`,
    [term]
  );

  let postVisClause = `p.visibility = 'public'`;
  const postParams = [term];
  if (viewerId) {
    postParams.push(viewerId);
    if (followingIds.length > 0) {
      const fPh = followingIds.map((_, i) => `$${i + 3}`).join(', ');
      postVisClause = `(p.visibility = 'public' OR p.author_id = $2 OR (p.visibility = 'followers' AND p.author_id IN (${fPh})))`;
      postParams.push(...followingIds);
    } else {
      postVisClause = `(p.visibility = 'public' OR p.author_id = $2)`;
    }
  }

  const postsRes = await query(
    `SELECT p.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher,
            up.avatar_key AS author_avatar_key, up.college AS author_college
     FROM posts p
     JOIN users u ON u.id = p.author_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE p.is_removed = FALSE
       AND ${postVisClause}
       AND (LOWER(p.title) LIKE $1 OR LOWER(p.description) LIKE $1 OR LOWER(p.subject) LIKE $1 OR LOWER(p.hashtags::text) LIKE $1)
     ORDER BY p.created_at DESC
     LIMIT 12`,
    postParams
  );

  const classParams = [term];
  let classVis = `c.visibility = 'public'`;
  if (myClassroomIds.length > 0) {
    const cPh = myClassroomIds.map((_, i) => `$${i + 2}`).join(', ');
    classVis = `(c.visibility = 'public' OR c.id IN (${cPh}))`;
    classParams.push(...myClassroomIds);
  }
  const classroomsRes = await query(
    `SELECT c.id, c.name, c.subject, c.course, c.semester, c.visibility
     FROM classrooms c
     WHERE c.is_archived = FALSE
       AND ${classVis}
       AND (LOWER(c.name) LIKE $1 OR LOWER(c.subject) LIKE $1 OR LOWER(c.description) LIKE $1)
     LIMIT 10`,
    classParams
  );

  const comParams = [term];
  let comVis = `com.visibility = 'public'`;
  if (myCommunityIds.length > 0) {
    const comPh = myCommunityIds.map((_, i) => `$${i + 2}`).join(', ');
    comVis = `(com.visibility = 'public' OR com.id IN (${comPh}))`;
    comParams.push(...myCommunityIds);
  }
  const communitiesRes = await query(
    `SELECT com.id, com.name, com.slug, com.category, com.visibility, com.description
     FROM communities com
     WHERE ${comVis}
       AND (LOWER(com.name) LIKE $1 OR LOWER(com.category) LIKE $1 OR LOWER(com.description) LIKE $1)
     LIMIT 10`,
    comParams
  );

  const subjectsRes = await query(
    `SELECT subject, COUNT(*)::int AS post_count
     FROM posts
     WHERE is_removed = FALSE AND visibility = 'public' AND LOWER(subject) LIKE $1
     GROUP BY subject
     ORDER BY post_count DESC
     LIMIT 8`,
    [term]
  );

  const hydratedPosts = await hydratePosts(postsRes.rows, viewerId);

  res.json({
    users: usersRes.rows,
    posts: hydratedPosts,
    subjects: subjectsRes.rows,
    classrooms: classroomsRes.rows,
    communities: communitiesRes.rows,
  });
});
