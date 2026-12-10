import { Router } from 'express';
import {
  listAdminUsers,
  listAuditLogs,
  listReports,
  reviewReport,
  reviewReportSchema,
  setTeacherBadge,
  teacherBadgeSchema,
} from '../controllers/adminController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();

router.use(requireAuth, requireRole('platform_admin'));

router.get('/users', listAdminUsers);
router.patch('/users/:id/teacher-badge', validateBody(teacherBadgeSchema), setTeacherBadge);
router.get('/reports', listReports);
router.patch('/reports/:id', validateBody(reviewReportSchema), reviewReport);
router.get('/audit-logs', listAuditLogs);

export default router;
