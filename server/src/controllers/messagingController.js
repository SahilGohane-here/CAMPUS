import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { asyncHandler, badRequest, forbidden, notFound } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';

let ioRef = null;
export function setMessagingSocketIO(io) {
  ioRef = io;
}

export const directConversationSchema = z.object({
  recipientId: z.string().uuid(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(''),
  imageKey: z.string().max(350).optional().nullable(),
  memberIds: z.array(z.string().uuid()).max(100).optional().default([]),
});

export const sendMessageSchema = z.object({
  content: z.string().trim().max(5000).optional().default(''),
  attachments: z
    .array(
      z.object({
        objectId: z.string().uuid().optional().nullable(),
        fileKey: z.string().min(1),
        fileName: z.string().min(1),
        mimeType: z.string().min(3),
        mediaType: z.enum(['image', 'pdf', 'doc']),
        fileSize: z.number().int().nonnegative().optional().default(0),
      })
    )
    .max(15)
    .optional()
    .default([]),
});

function buildDirectPairKey(userA, userB) {
  return [userA, userB].sort().join(':');
}

export const listConversations = asyncHandler(async (req, res) => {
  const convRes = await query(
    `SELECT c.id, c.type, c.last_message_at, c.created_at,
            cm.last_read_at,
            cg.id AS group_id, cg.name AS group_name, cg.description AS group_description,
            cg.image_key AS group_image_key, cg.only_admins_can_message
     FROM conversations c
     JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1
     LEFT JOIN chat_groups cg ON cg.conversation_id = c.id
     ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC`,
    [req.user.id]
  );

  const conversations = await Promise.all(
    convRes.rows.map(async (conv) => {
      const membersRes = await query(
        `SELECT u.id, u.full_name, u.username, u.is_teacher, u.last_active_at,
                p.avatar_key, p.college, p.privacy_settings,
                gm.role AS group_role
         FROM conversation_members cm
         JOIN users u ON u.id = cm.user_id
         LEFT JOIN user_profiles p ON p.user_id = u.id
         LEFT JOIN group_members gm ON gm.group_id = $2 AND gm.user_id = u.id
         WHERE cm.conversation_id = $1`,
        [conv.id, conv.group_id]
      );

      const lastMsgRes = await query(
        `SELECT m.id, m.content, m.sender_id, m.created_at, m.is_deleted
         FROM messages m
         WHERE m.conversation_id = $1
         ORDER BY m.created_at DESC
         LIMIT 1`,
        [conv.id]
      );

      const unreadRes = await query(
        `SELECT COUNT(*)::int AS unread_count
         FROM messages m
         WHERE m.conversation_id = $1
           AND m.sender_id <> $2
           AND m.is_deleted = FALSE
           AND ($3::timestamptz IS NULL OR m.created_at > $3)`,
        [conv.id, req.user.id, conv.last_read_at]
      );

      const otherMembers = membersRes.rows
        .filter((m) => m.id !== req.user.id)
        .map((m) => ({
          id: m.id,
          fullName: m.full_name,
          username: m.username,
          isTeacher: m.is_teacher,
          avatarKey: m.avatar_key,
          college: m.college,
          groupRole: m.group_role,
          lastActiveAt: m.privacy_settings?.showOnlineStatus !== false ? m.last_active_at : null,
        }));

      const selfMember = membersRes.rows.find((m) => m.id === req.user.id);
      const directPeer =
        otherMembers[0] ||
        (selfMember
          ? {
              id: selfMember.id,
              fullName: selfMember.full_name,
              username: selfMember.username,
              isTeacher: selfMember.is_teacher,
              avatarKey: selfMember.avatar_key,
              college: selfMember.college,
              groupRole: selfMember.group_role,
              lastActiveAt: selfMember.last_active_at,
              isSelf: true,
            }
          : null);

      return {
        ...conv,
        members: membersRes.rows.map((m) => ({
          id: m.id,
          fullName: m.full_name,
          username: m.username,
          isTeacher: m.is_teacher,
          avatarKey: m.avatar_key,
          groupRole: m.group_role,
        })),
        peer: conv.type === 'direct' ? directPeer : null,
        lastMessage: lastMsgRes.rows[0] || null,
        unreadCount: unreadRes.rows[0]?.unread_count || 0,
      };
    })
  );

  res.json({ conversations });
});

export const getOrCreateDirectConversation = asyncHandler(async (req, res) => {
  const { recipientId } = req.validatedBody;
  const isSelf = recipientId === req.user.id;

  if (!isSelf) {
    const blocked = await query(
      `SELECT 1 FROM blocked_users
       WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
      [req.user.id, recipientId]
    );
    if (blocked.rowCount > 0) {
      throw forbidden('Messaging is unavailable due to block settings');
    }

    const recipientRes = await query(
      `SELECT u.id, p.privacy_settings
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = $1 AND u.is_active = TRUE`,
      [recipientId]
    );
    if (recipientRes.rowCount === 0) throw notFound('Recipient user not found');

    const allow = recipientRes.rows[0].privacy_settings?.allowMessagesFrom || 'everyone';
    if (allow === 'nobody') {
      throw forbidden('This user is not accepting private messages');
    }
    if (allow === 'followers') {
      const follows = await query(
        'SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2',
        [req.user.id, recipientId]
      );
      if (follows.rowCount === 0) {
        throw forbidden('This user only accepts messages from followers');
      }
    }
  }

  const pairKey = buildDirectPairKey(req.user.id, recipientId);
  const existing = await query('SELECT * FROM conversations WHERE direct_pair_key = $1', [pairKey]);
  if (existing.rowCount > 0) {
    return res.json({ conversation: existing.rows[0] });
  }

  const created = await withTransaction(async (client) => {
    const conv = await client.query(
      `INSERT INTO conversations (type, direct_pair_key) VALUES ('direct', $1) RETURNING *`,
      [pairKey]
    );
    const convId = conv.rows[0].id;
    if (isSelf) {
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)`,
        [convId, req.user.id]
      );
    } else {
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)`,
        [convId, req.user.id, recipientId]
      );
    }
    return conv.rows[0];
  });

  return res.status(201).json({ conversation: created });
});

export const getMessages = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await query(
    'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
    [id, req.user.id]
  );
  if (mem.rowCount === 0) throw forbidden('You are not a member of this conversation');

  const msgRes = await query(
    `SELECT m.*, u.full_name AS sender_name, u.username AS sender_username, u.is_teacher AS sender_is_teacher,
            p.avatar_key AS sender_avatar_key
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE m.conversation_id = $1
     ORDER BY m.created_at ASC
     LIMIT 200`,
    [id]
  );

  const msgIds = msgRes.rows.map((m) => m.id);
  const attMap = new Map();
  const readMap = new Map();

  if (msgIds.length > 0) {
    const placeholders = msgIds.map((_, i) => `$${i + 1}`).join(', ');
    const attRes = await query(
      `SELECT * FROM message_attachments WHERE message_id IN (${placeholders})`,
      msgIds
    );
    for (const a of attRes.rows) {
      if (!attMap.has(a.message_id)) attMap.set(a.message_id, []);
      attMap.get(a.message_id).push(a);
    }

    const readRes = await query(
      `SELECT message_id, user_id, read_at FROM message_reads WHERE message_id IN (${placeholders})`,
      msgIds
    );
    for (const r of readRes.rows) {
      if (!readMap.has(r.message_id)) readMap.set(r.message_id, []);
      readMap.get(r.message_id).push(r);
    }
  }

  const messages = msgRes.rows.map((m) => ({
    ...m,
    content: m.is_deleted ? 'This message was deleted' : m.content,
    attachments: m.is_deleted ? [] : attMap.get(m.id) || [],
    readBy: readMap.get(m.id) || [],
  }));

  res.json({ messages });
});

export const sendMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { content, attachments } = req.validatedBody;
  if (!content && attachments.length === 0) {
    throw badRequest('Message text or attachment is required');
  }

  const memRes = await query(
    `SELECT cm.*, c.type, cg.id AS group_id, cg.only_admins_can_message
     FROM conversation_members cm
     JOIN conversations c ON c.id = cm.conversation_id
     LEFT JOIN chat_groups cg ON cg.conversation_id = c.id
     WHERE cm.conversation_id = $1 AND cm.user_id = $2`,
    [id, req.user.id]
  );
  if (memRes.rowCount === 0) throw forbidden('You are not a member of this conversation');
  const convInfo = memRes.rows[0];

  if (convInfo.type === 'group' && convInfo.only_admins_can_message) {
    const adminCheck = await query(
      'SELECT 1 FROM group_admins WHERE group_id = $1 AND user_id = $2',
      [convInfo.group_id, req.user.id]
    );
    if (adminCheck.rowCount === 0) {
      throw forbidden('Only group admins can send messages in this group');
    }
  }

  if (convInfo.type === 'direct') {
    const peerRes = await query(
      'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2',
      [id, req.user.id]
    );
    const peerId = peerRes.rows[0]?.user_id;
    if (peerId) {
      const blocked = await query(
        `SELECT 1 FROM blocked_users
         WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
        [req.user.id, peerId]
      );
      if (blocked.rowCount > 0) {
        throw forbidden('Cannot send message due to block settings');
      }
    }
  }

  const message = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO messages (conversation_id, sender_id, content)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [id, req.user.id, content]
    );
    const created = ins.rows[0];

    for (const att of attachments) {
      await client.query(
        `INSERT INTO message_attachments (message_id, object_id, file_key, file_name, mime_type, media_type, file_size)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          created.id,
          att.objectId || null,
          att.fileKey,
          att.fileName,
          att.mimeType,
          att.mediaType,
          att.fileSize || 0,
        ]
      );
    }

    if (convInfo.group_id) {
      await client.query(`INSERT INTO group_messages (group_id, message_id) VALUES ($1, $2)`, [
        convInfo.group_id,
        created.id,
      ]);
    }

    await client.query('UPDATE conversations SET last_message_at = NOW() WHERE id = $1', [id]);
    await client.query(
      'UPDATE conversation_members SET last_read_at = NOW() WHERE conversation_id = $1 AND user_id = $2',
      [id, req.user.id]
    );

    return created;
  });

  const fullMessage = {
    ...message,
    sender_name: req.user.fullName,
    sender_username: req.user.username,
    sender_is_teacher: req.user.isTeacher,
    attachments,
    readBy: [],
  };

  if (ioRef) {
    ioRef.to(`conv:${id}`).emit('message:new', fullMessage);
  }

  const othersRes = await query(
    'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2',
    [id, req.user.id]
  );
  for (const other of othersRes.rows) {
    if (ioRef) {
      ioRef.to(`user:${other.user_id}`).emit('conversation:updated', { conversationId: id, message: fullMessage });
    }
    await createNotification({
      userId: other.user_id,
      actorId: req.user.id,
      type: 'message',
      title: `New message from ${req.user.fullName}`,
      body: content ? content.slice(0, 100) : 'Sent an attachment',
      link: `/chat?conv=${id}`,
      preferenceKey: 'messages',
    });
  }

  res.status(201).json({ message: fullMessage });
});

export const markConversationRead = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await query(
    'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
    [id, req.user.id]
  );
  if (mem.rowCount === 0) throw forbidden('Not a member of this conversation');

  await query(
    'UPDATE conversation_members SET last_read_at = NOW() WHERE conversation_id = $1 AND user_id = $2',
    [id, req.user.id]
  );

  const unreadMsgs = await query(
    `SELECT id FROM messages WHERE conversation_id = $1 AND sender_id <> $2`,
    [id, req.user.id]
  );
  for (const m of unreadMsgs.rows) {
    await query(
      `INSERT INTO message_reads (message_id, user_id) VALUES ($1, $2) ON CONFLICT (message_id, user_id) DO NOTHING`,
      [m.id, req.user.id]
    );
  }

  if (ioRef) {
    ioRef.to(`conv:${id}`).emit('message:read', {
      conversationId: id,
      userId: req.user.id,
      readAt: new Date().toISOString(),
    });
  }

  res.json({ read: true });
});

export const deleteMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const msgRes = await query(
    `SELECT m.*, cg.id AS group_id
     FROM messages m
     LEFT JOIN chat_groups cg ON cg.conversation_id = m.conversation_id
     WHERE m.id = $1`,
    [id]
  );
  if (msgRes.rowCount === 0) throw notFound('Message not found');
  const msg = msgRes.rows[0];

  let allowed = msg.sender_id === req.user.id;
  if (!allowed && msg.group_id) {
    const adminRes = await query(
      'SELECT 1 FROM group_admins WHERE group_id = $1 AND user_id = $2',
      [msg.group_id, req.user.id]
    );
    allowed = adminRes.rowCount > 0;
  }
  if (!allowed) throw forbidden('You do not have permission to delete this message');

  await query('UPDATE messages SET is_deleted = TRUE, updated_at = NOW() WHERE id = $1', [id]);
  if (ioRef) {
    ioRef.to(`conv:${msg.conversation_id}`).emit('message:deleted', {
      conversationId: msg.conversation_id,
      messageId: id,
    });
  }
  res.json({ deleted: true });
});

export const createGroupChat = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const uniqueMembers = [...new Set([req.user.id, ...data.memberIds])];

  const group = await withTransaction(async (client) => {
    const conv = await client.query(
      `INSERT INTO conversations (type) VALUES ('group') RETURNING id`
    );
    const convId = conv.rows[0].id;

    const grp = await client.query(
      `INSERT INTO chat_groups (conversation_id, name, description, image_key, creator_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [convId, data.name, data.description, data.imageKey || null, req.user.id]
    );
    const createdGroup = grp.rows[0];

    for (const uid of uniqueMembers) {
      const role = uid === req.user.id ? 'admin' : 'member';
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [convId, uid]
      );
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [createdGroup.id, uid, role]
      );
    }

    await client.query(
      `INSERT INTO group_admins (group_id, user_id, promoted_by) VALUES ($1, $2, $2)`,
      [createdGroup.id, req.user.id]
    );

    return createdGroup;
  });

  for (const uid of data.memberIds) {
    if (uid !== req.user.id) {
      await createNotification({
        userId: uid,
        actorId: req.user.id,
        type: 'group_invite',
        title: `${req.user.fullName} added you to group "${data.name}"`,
        link: `/chat?conv=${group.conversation_id}`,
        preferenceKey: 'messages',
      });
    }
  }

  res.status(201).json({ group });
});

async function assertGroupAdmin(groupId, userId) {
  const adminRes = await query(
    'SELECT 1 FROM group_admins WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  if (adminRes.rowCount === 0) {
    throw forbidden('Only group admins can perform this action');
  }
}

export const addGroupMembers = asyncHandler(async (req, res) => {
  const { id } = req.params;
  await assertGroupAdmin(id, req.user.id);

  const grpRes = await query('SELECT * FROM chat_groups WHERE id = $1', [id]);
  if (grpRes.rowCount === 0) throw notFound('Group not found');
  const grp = grpRes.rows[0];

  const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds : [];
  for (const uid of userIds) {
    await query(
      `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [grp.conversation_id, uid]
    );
    await query(
      `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`,
      [id, uid]
    );
  }
  res.json({ addedCount: userIds.length });
});

export const manageGroupMember = asyncHandler(async (req, res) => {
  const { id, userId } = req.params;
  const { role, remove } = req.body || {};
  await assertGroupAdmin(id, req.user.id);

  const grpRes = await query('SELECT * FROM chat_groups WHERE id = $1', [id]);
  if (grpRes.rowCount === 0) throw notFound('Group not found');
  const grp = grpRes.rows[0];

  if (remove) {
    if (userId === grp.creator_id) throw forbidden('Cannot remove group creator');
    await query('DELETE FROM group_admins WHERE group_id = $1 AND user_id = $2', [id, userId]);
    await query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [id, userId]);
    await query('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
      grp.conversation_id,
      userId,
    ]);
    return res.json({ removed: true });
  }

  if (role === 'admin') {
    await query(
      `INSERT INTO group_admins (group_id, user_id, promoted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [id, userId, req.user.id]
    );
    await query(`UPDATE group_members SET role = 'admin' WHERE group_id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
  } else if (role === 'member') {
    if (userId === grp.creator_id) throw forbidden('Cannot demote group creator');
    await query('DELETE FROM group_admins WHERE group_id = $1 AND user_id = $2', [id, userId]);
    await query(`UPDATE group_members SET role = 'member' WHERE group_id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
  }

  return res.json({ updated: true });
});

export const updateGroupSettings = asyncHandler(async (req, res) => {
  const { id } = req.params;
  await assertGroupAdmin(id, req.user.id);
  const { name, description, onlyAdminsCanMessage } = req.body || {};

  const updated = await query(
    `UPDATE chat_groups
     SET name = COALESCE($1, name),
         description = COALESCE($2, description),
         only_admins_can_message = COALESCE($3, only_admins_can_message),
         updated_at = NOW()
     WHERE id = $4
     RETURNING *`,
    [
      name ?? null,
      description ?? null,
      typeof onlyAdminsCanMessage === 'boolean' ? onlyAdminsCanMessage : null,
      id,
    ]
  );
  res.json({ group: updated.rows[0] });
});

export const pinMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isPinned = Boolean(req.body?.isPinned);

  const msgRes = await query(
    `SELECT m.*, cg.id AS group_id
     FROM messages m
     LEFT JOIN chat_groups cg ON cg.conversation_id = m.conversation_id
     WHERE m.id = $1`,
    [id]
  );
  if (msgRes.rowCount === 0) throw notFound('Message not found');
  const msg = msgRes.rows[0];

  if (msg.group_id) {
    await assertGroupAdmin(msg.group_id, req.user.id);
    await query('UPDATE group_messages SET is_pinned = $1 WHERE group_id = $2 AND message_id = $3', [
      isPinned,
      msg.group_id,
      id,
    ]);
  }

  await query('UPDATE messages SET is_pinned = $1 WHERE id = $2', [isPinned, id]);
  res.json({ isPinned });
});
