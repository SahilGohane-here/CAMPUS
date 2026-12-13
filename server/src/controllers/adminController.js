import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { asyncHandler, notFound } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';

export const teacherBadgeSchema = z.object({
  isTeacher: z.boolean(),
});

export const reviewReportSchema = z.object({
  status: z.enum(['reviewed', 'resolved', 'dismissed']),
  action: z.enum(['none', 'remove_post', 'deactivate_user']).optional().default('none'),
  notes: z.string().trim().max(500).optional().default(''),
});

export const listAdminUsers = asyncHandler(async (req, res) => {
  const search = String(req.query.q || '').trim().toLowerCase();
  const rows = await query(
    `SELECT u.id, u.full_name, u.username, u.email, u.is_teacher, u.teacher_verified_at,
            u.is_active, u.created_at, p.college, p.course
     FROM users u
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE ($1 = '' OR LOWER(u.full_name) LIKE $2 OR LOWER(u.username) LIKE $2 OR LOWER(u.email) LIKE $2)
     ORDER BY u.created_at DESC
     LIMIT 100`,
    [search, `%${search}%`]
  );
  const userIds = rows.rows.map((u) => u.id);
  const rolesMap = new Map();
  if (userIds.length > 0) {
    const placeholders = userIds.map((_, i) => `$${i + 1}`).join(', ');
    const rRes = await query(`SELECT user_id, role FROM user_roles WHERE user_id IN (${placeholders})`, userIds);
    for (const r of rRes.rows) {
      if (!rolesMap.has(r.user_id)) rolesMap.set(r.user_id, []);
      rolesMap.get(r.user_id).push(r.role);
    }
  }
  const users = rows.rows.map((u) => ({
    ...u,
    roles: rolesMap.get(u.id) || ['student'],
  }));
  res.json({ users });
});

export const setTeacherBadge = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { isTeacher } = req.validatedBody;

  const userRes = await query('SELECT id, full_name FROM users WHERE id = $1', [id]);
  if (userRes.rowCount === 0) throw notFound('User not found', 'USER_NOT_FOUND');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE users
       SET is_teacher = $1,
           teacher_verified_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           teacher_verified_by = CASE WHEN $1 THEN $2::uuid ELSE NULL END,
           updated_at = NOW()
       WHERE id = $3`,
      [isTeacher, req.user.id, id]
    );

    if (isTeacher) {
      await client.query(
        `INSERT INTO user_roles (user_id, role, assigned_by)
         VALUES ($1, 'teacher', $2)
         ON CONFLICT (user_id, role) DO NOTHING`,
        [id, req.user.id]
      );
    } else {
      await client.query(`DELETE FROM user_roles WHERE user_id = $1 AND role = 'teacher'`, [id]);
    }

    await client.query(
      `INSERT INTO moderation_actions (admin_id, target_type, target_id, action, notes)
       VALUES ($1, 'user', $2, $3, $4)`,
      [
        req.user.id,
        id,
        isTeacher ? 'grant_teacher_badge' : 'revoke_teacher_badge',
        `Teacher badge ${isTeacher ? 'granted' : 'revoked'} by platform admin`,
      ]
    );
  });

  await createNotification({
    userId: id,
    actorId: req.user.id,
    type: 'teacher_badge',
    title: isTeacher
      ? 'Your official Teacher badge has been verified'
      : 'Your Teacher badge status was updated',
    link: '/profile',
  });

  res.json({ userId: id, isTeacher });
});

export const listReports = asyncHandler(async (req, res) => {
  const status = req.query.status || 'pending';
  const rows = await query(
    `SELECT r.*, u.full_name AS reporter_name, u.username AS reporter_username
     FROM reports r
     JOIN users u ON u.id = r.reporter_id
     WHERE ($1 = 'all' OR r.status = $1)
     ORDER BY r.created_at DESC
     LIMIT 100`,
    [status]
  );
  res.json({ reports: rows.rows });
});

export const reviewReport = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, action, notes } = req.validatedBody;

  const repRes = await query('SELECT * FROM reports WHERE id = $1', [id]);
  if (repRes.rowCount === 0) throw notFound('Report not found', 'REPORT_NOT_FOUND');
  const report = repRes.rows[0];

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE reports SET status = $1, reviewed_by = $2, reviewed_at = NOW() WHERE id = $3`,
      [status, req.user.id, id]
    );

    if (action === 'remove_post' && report.target_type === 'post') {
      await client.query('UPDATE posts SET is_removed = TRUE, updated_at = NOW() WHERE id = $1', [
        report.target_id,
      ]);
    } else if (action === 'deactivate_user' && report.target_type === 'user') {
      await client.query('UPDATE users SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [
        report.target_id,
      ]);
    }

    await client.query(
      `INSERT INTO moderation_actions (admin_id, target_type, target_id, action, notes)
       VALUES ($1, $2, $3, $4, $5)`,
      [req.user.id, report.target_type, report.target_id, `report_${status}:${action}`, notes]
    );
  });

  res.json({ updated: true, status, action });
});

export const listAuditLogs = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT m.*, u.username AS admin_username, u.full_name AS admin_name
     FROM moderation_actions m
     JOIN users u ON u.id = m.admin_id
     ORDER BY m.created_at DESC
     LIMIT 100`
  );
  res.json({ logs: rows.rows });
});
