import { Router } from 'express';
import {
  blockUser,
  changePassword,
  changePasswordSchema,
  deleteDownloadedNote,
  followUser,
  getBlockedUsers,
  getFollowers,
  getFollowing,
  getMyProfile,
  getSavedPosts,
  getSuggestedUsers,
  getUserPosts,
  getUserProfile,
  listDownloadedNotes,
  recordDownloadedNote,
  recordDownloadSchema,
  unblockUser,
  unfollowUser,
  updateMyProfile,
  updateProfileSchema,
} from '../controllers/userController.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();

router.get('/profile/me', requireAuth, getMyProfile);
router.patch('/profile/me', requireAuth, validateBody(updateProfileSchema), updateMyProfile);
router.post('/profile/change-password', requireAuth, validateBody(changePasswordSchema), changePassword);
router.get('/profile/saved', requireAuth, getSavedPosts);
router.get('/profile/downloads', requireAuth, listDownloadedNotes);
router.post('/profile/downloads', requireAuth, validateBody(recordDownloadSchema), recordDownloadedNote);
router.delete('/profile/downloads/:id', requireAuth, deleteDownloadedNote);
router.get('/profile/blocked', requireAuth, getBlockedUsers);
router.get('/profile/:id/posts', optionalAuth, getUserPosts);
router.get('/profile/:id/followers', optionalAuth, getFollowers);
router.get('/profile/:id/following', optionalAuth, getFollowing);

router.get('/users/suggested', requireAuth, getSuggestedUsers);
router.get('/users/:id', optionalAuth, getUserProfile);
router.post('/users/:id/follow', requireAuth, followUser);
router.delete('/users/:id/follow', requireAuth, unfollowUser);
router.post('/users/:id/block', requireAuth, blockUser);
router.delete('/users/:id/block', requireAuth, unblockUser);

export default router;
