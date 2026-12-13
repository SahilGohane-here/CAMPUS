import express, { Router } from 'express';
import {
  completeUpload,
  completeUploadSchema,
  deleteUpload,
  directUpload,
  getSignedAccessUrl,
  presignUpload,
  presignUploadSchema,
  streamStoredFile,
  uploadBinaryContent,
} from '../controllers/uploadController.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
const maxLimitMb = Math.max(55, Number(process.env.MAX_FILE_SIZE_MB || 50) + 5);
const rawUploadLimit = `${maxLimitMb}mb`;

router.post('/presign', requireAuth, validateBody(presignUploadSchema), presignUpload);
router.put(
  '/binary/:objectId',
  requireAuth,
  express.raw({ type: () => true, limit: rawUploadLimit }),
  uploadBinaryContent
);
router.post(
  '/',
  requireAuth,
  express.raw({ type: (req) => !req.is('application/json'), limit: rawUploadLimit }),
  directUpload
);
router.post('/complete', requireAuth, validateBody(completeUploadSchema), completeUpload);
router.get('/access', optionalAuth, getSignedAccessUrl);
router.get('/access/:id', optionalAuth, getSignedAccessUrl);
router.get('/file/:id', optionalAuth, streamStoredFile);
router.delete('/:id', requireAuth, deleteUpload);

export default router;
