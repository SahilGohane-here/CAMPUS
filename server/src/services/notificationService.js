import { query } from '../config/db.js';

let ioInstance = null;

export function setNotificationSocketIO(io) {
  ioInstance = io;
}

export async function createNotification({
  userId,
  actorId = null,
  type,
  title,
  body = '',
  link = '',
  metadata = {},
  preferenceKey = null,
}) {
  if (!userId || userId === actorId) return null;

  if (preferenceKey) {
    const prefRes = await query(
      'SELECT notification_settings FROM user_profiles WHERE user_id = $1',
      [userId]
    );
    const settings = prefRes.rows[0]?.notification_settings || {};
    if (settings[preferenceKey] === false) {
      return null;
    }
  }

  const res = await query(
    `INSERT INTO notifications (user_id, actor_id, type, title, body, link, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING *`,
    [userId, actorId, type, title, body, link, JSON.stringify(metadata)]
  );

  const notification = res.rows[0];
  if (ioInstance) {
    ioInstance.to(`user:${userId}`).emit('notification:new', notification);
  }
  return notification;
}

export async function logActivity({ userId, action, entityType, entityId = null, details = {} }) {
  await query(
    `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [userId, action, entityType, entityId, JSON.stringify(details)]
  ).catch(() => {});
}
