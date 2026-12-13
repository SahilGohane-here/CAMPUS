import { Router } from 'express';
import {
  addComment,
  commentSchema,
  createPost,
  createPostSchema,
  deleteComment,
  deletePost,
  editComment,
  getHomeHighlights,
  getPostById,
  globalSearch,
  listPosts,
  recordAndDownloadPost,
  reportPost,
  reportPostSchema,
  toggleBookmark,
  toggleLike,
  updatePost,
  updatePostSchema,
} from '../controllers/postController.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();

router.get('/search', optionalAuth, globalSearch);
router.get('/posts/highlights', optionalAuth, getHomeHighlights);
router.get('/posts', optionalAuth, listPosts);
router.post('/posts', requireAuth, validateBody(createPostSchema), createPost);
router.get('/posts/:id', optionalAuth, getPostById);
router.patch('/posts/:id', requireAuth, validateBody(updatePostSchema), updatePost);
router.delete('/posts/:id', requireAuth, deletePost);
router.post('/posts/:id/like', requireAuth, toggleLike);
router.post('/posts/:id/bookmark', requireAuth, toggleBookmark);
router.post('/posts/:id/comments', requireAuth, validateBody(commentSchema), addComment);
router.patch('/posts/comments/:commentId', requireAuth, editComment);
router.delete('/posts/comments/:commentId', requireAuth, deleteComment);
router.post('/posts/:id/download', optionalAuth, recordAndDownloadPost);
router.post('/posts/:id/report', requireAuth, validateBody(reportPostSchema), reportPost);

export default router;
