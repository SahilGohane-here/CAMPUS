import { Router } from 'express';
import {
  addGroupMembers,
  createGroupChat,
  createGroupSchema,
  deleteMessage,
  directConversationSchema,
  getMessages,
  getOrCreateDirectConversation,
  listConversations,
  manageGroupMember,
  markConversationRead,
  pinMessage,
  sendMessage,
  sendMessageSchema,
  updateGroupSettings,
} from '../controllers/messagingController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth);

router.get('/conversations', listConversations);
router.post('/conversations', validateBody(directConversationSchema), getOrCreateDirectConversation);
router.get('/conversations/:id/messages', getMessages);
router.post('/conversations/:id/messages', validateBody(sendMessageSchema), sendMessage);
router.post('/conversations/:id/read', markConversationRead);

router.delete('/messages/:id', deleteMessage);
router.patch('/messages/:id/pin', pinMessage);

router.post('/groups', validateBody(createGroupSchema), createGroupChat);
router.post('/groups/:id/members', addGroupMembers);
router.patch('/groups/:id/members/:userId', manageGroupMember);
router.patch('/groups/:id', updateGroupSettings);

export default router;
