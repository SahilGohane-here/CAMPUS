import { Router } from 'express';
import {
  communityMessageSchema,
  communityPostSchema,
  createCommunity,
  createCommunitySchema,
  deleteCommunity,
  getCommunityDetail,
  joinCommunity,
  leaveCommunity,
  listCommunities,
  manageCommunityMember,
  moderateCommunityPost,
  postCommunityMessage,
  createCommunityPost,
  reviewCommunityRequest,
  updateCommunity,
  updateCommunitySchema,
} from '../controllers/communityController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth);

router.get('/', listCommunities);
router.post('/', validateBody(createCommunitySchema), createCommunity);
router.get('/:id', getCommunityDetail);
router.patch('/:id', validateBody(updateCommunitySchema), updateCommunity);
router.delete('/:id', deleteCommunity);
router.post('/:id/join', joinCommunity);
router.post('/:id/leave', leaveCommunity);
router.patch('/:id/requests/:reqId', reviewCommunityRequest);
router.patch('/:id/members/:userId', manageCommunityMember);
router.post('/:id/posts', validateBody(communityPostSchema), createCommunityPost);
router.post('/:id/announcements', validateBody(communityPostSchema), createCommunityPost);
router.patch('/:id/posts/:postId', moderateCommunityPost);
router.post('/:id/messages', validateBody(communityMessageSchema), postCommunityMessage);

export default router;
