import { Router } from 'express';
import {
  announcementSchema,
  assignmentSchema,
  classroomAISchema,
  createAssignment,
  createClassroom,
  createClassroomSchema,
  deleteAnnouncement,
  deleteClassroom,
  getClassroomAIHistory,
  getClassroomDetail,
  gradeSchema,
  gradeSubmission,
  inviteToClassroom,
  joinByCode,
  leaveClassroom,
  listAssignments,
  listClassrooms,
  listSubmissions,
  manageClassroomMember,
  materialSchema,
  postAnnouncement,
  requestOrJoinClassroom,
  reviewJoinRequest,
  runClassroomAI,
  submissionSchema,
  submitAssignment,
  updateClassroom,
  updateClassroomSchema,
  uploadClassroomMaterial,
} from '../controllers/classroomController.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth);

router.get('/classrooms', listClassrooms);
router.post('/classrooms', validateBody(createClassroomSchema), createClassroom);
router.post('/classrooms/join', joinByCode);
router.get('/classrooms/:id', getClassroomDetail);
router.patch('/classrooms/:id', validateBody(updateClassroomSchema), updateClassroom);
router.delete('/classrooms/:id', deleteClassroom);
router.post('/classrooms/:id/join', requestOrJoinClassroom);
router.post('/classrooms/:id/leave', leaveClassroom);
router.post('/classrooms/:id/invite', inviteToClassroom);
router.patch('/classrooms/:id/members/:userId', manageClassroomMember);
router.patch('/classrooms/:id/requests/:reqId', reviewJoinRequest);
router.post('/classrooms/:id/announcements', validateBody(announcementSchema), postAnnouncement);
router.delete('/classrooms/:id/announcements/:annId', deleteAnnouncement);
router.post('/classrooms/:id/materials', validateBody(materialSchema), uploadClassroomMaterial);
router.post('/classrooms/:id/assignments', validateBody(assignmentSchema), createAssignment);
router.get('/classrooms/:id/assignments', listAssignments);
router.post('/classrooms/:id/ai', aiLimiter, validateBody(classroomAISchema), runClassroomAI);
router.get('/classrooms/:id/ai/history', getClassroomAIHistory);

router.post('/assignments/:id/submit', validateBody(submissionSchema), submitAssignment);
router.get('/assignments/:id/submissions', listSubmissions);
router.patch('/submissions/:id/grade', validateBody(gradeSchema), gradeSubmission);

export default router;
