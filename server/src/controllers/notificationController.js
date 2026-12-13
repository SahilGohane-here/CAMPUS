import { query } from '../config/db.js';
import { asyncHandler, notFound } from '../utils/errors.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT n.*, u.full_name AS actor_name, u.username AS actor_username, p.avatar_key AS actor_avatar_key
     FROM notifications n
     LEFT JOIN users u ON u.id = n.actor_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE n.user_id = $1
     ORDER BY n.created_at DESC
     LIMIT 50`,
    [req.user.id]
  );

  const unreadRes = await query(
    'SELECT COUNT(*)::int AS unread_count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [req.user.id]
  );

  res.json({
    notifications: rows.rows,
    unreadCount: unreadRes.rows[0].unread_count,
  });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const updated = await query(
    'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id',
    [id, req.user.id]
  );
  if (updated.rowCount === 0) throw notFound('Notification not found');
  res.json({ read: true });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  await query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE', [
    req.user.id,
  ]);
  res.json({ readAll: true });
});
