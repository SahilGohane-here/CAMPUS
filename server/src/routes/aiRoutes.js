import { Router } from 'express';
import {
  createAIProvider,
  createProviderSchema,
  deleteAIProvider,
  fetchProviderModels,
  getAICatalog,
  listMyAIProviders,
  setDefaultAIProvider,
  testDraftAIProvider,
  testSavedAIProvider,
  updateAIProvider,
  updateProviderSchema,
} from '../controllers/aiProviderController.js';
import {
  aiChat,
  aiChatSchema,
  aiChatStream,
  aiTextActionSchema,
  deleteAIConversation,
  explainTopic,
  generateQuiz,
  getAIConversation,
  ingestDocumentSchema,
  ingestPersonalNote,
  listAIConversations,
  renameAIConversation,
  summarizeNotes,
} from '../controllers/aiController.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth);

router.get('/providers/catalog', getAICatalog);
router.get('/providers', listMyAIProviders);
router.post('/providers', validateBody(createProviderSchema), createAIProvider);
router.post('/providers/test-draft', aiLimiter, validateBody(createProviderSchema), testDraftAIProvider);
router.patch('/providers/:id', validateBody(updateProviderSchema), updateAIProvider);
router.delete('/providers/:id', deleteAIProvider);
router.post('/providers/:id/test', aiLimiter, testSavedAIProvider);
router.patch('/providers/:id/default', setDefaultAIProvider);
router.get('/providers/:id/models', fetchProviderModels);

router.get('/conversations', listAIConversations);
router.get('/conversations/:id', getAIConversation);
router.patch('/conversations/:id', renameAIConversation);
router.delete('/conversations/:id', deleteAIConversation);
router.post('/documents/ingest', validateBody(ingestDocumentSchema), ingestPersonalNote);

router.post('/chat', aiLimiter, validateBody(aiChatSchema), aiChat);
router.post('/chat/stream', aiLimiter, validateBody(aiChatSchema), aiChatStream);
router.post('/summarize', aiLimiter, validateBody(aiTextActionSchema), summarizeNotes);
router.post('/generate-quiz', aiLimiter, validateBody(aiTextActionSchema), generateQuiz);
router.post('/explain', aiLimiter, validateBody(aiTextActionSchema), explainTopic);

export default router;
