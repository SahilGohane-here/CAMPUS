import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../config/db.js';
import { asyncHandler, badRequest, notFound } from '../utils/errors.js';
import { executeAITask, runRAGQuery } from '../ai/aiService.js';
import { indexDocumentChunks } from '../ai/documentRetrieval.js';

export const aiChatSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  message: z.string().trim().min(1).max(12000),
  mode: z.enum(['auto', 'platform', 'personal']).optional().default('auto'),
  providerId: z.string().uuid().optional().nullable(),
  model: z.string().trim().max(120).optional().nullable(),
  sourceIds: z.array(z.string().uuid()).max(10).optional().default([]),
  title: z.string().trim().max(180).optional(),
});

export const aiTextActionSchema = z.object({
  text: z.string().trim().max(50000).optional().default(''),
  sourceIds: z.array(z.string().uuid()).max(10).optional().default([]),
  topic: z.string().trim().max(500).optional().default(''),
  mode: z.enum(['auto', 'platform', 'personal']).optional().default('auto'),
  providerId: z.string().uuid().optional().nullable(),
  model: z.string().trim().max(120).optional().nullable(),
  questionCount: z.number().int().min(1).max(20).optional().default(5),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional().default('medium'),
});

export const ingestDocumentSchema = z.object({
  title: z.string().trim().min(1).max(180),
  content: z.string().trim().min(10).max(100000),
  sourceId: z.string().uuid().optional(),
});

export const listAIConversations = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT * FROM ai_conversations WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 50`,
    [req.user.id]
  );
  res.json({ conversations: rows.rows });
});

export const getAIConversation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const convRes = await query('SELECT * FROM ai_conversations WHERE id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  if (convRes.rowCount === 0) throw notFound('AI conversation not found');

  const msgRes = await query(
    'SELECT * FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at ASC',
    [id]
  );
  res.json({ conversation: convRes.rows[0], messages: msgRes.rows });
});

export const renameAIConversation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const title = String(req.body?.title || '').trim().slice(0, 180);
  if (!title) throw badRequest('Title is required');

  const updated = await query(
    'UPDATE ai_conversations SET title = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3 RETURNING *',
    [title, id, req.user.id]
  );
  if (updated.rowCount === 0) throw notFound('AI conversation not found');
  res.json({ conversation: updated.rows[0] });
});

export const deleteAIConversation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const del = await query('DELETE FROM ai_conversations WHERE id = $1 AND user_id = $2 RETURNING id', [
    id,
    req.user.id,
  ]);
  if (del.rowCount === 0) throw notFound('AI conversation not found');
  res.json({ deleted: true });
});

export const ingestPersonalNote = asyncHandler(async (req, res) => {
  const { title, content, sourceId } = req.validatedBody;
  const docId = sourceId || uuidv4();
  const count = await indexDocumentChunks({
    ownerId: req.user.id,
    sourceType: 'user_document',
    sourceId: docId,
    text: content,
    sectionTitle: title,
  });
  res.status(201).json({ sourceId: docId, title, chunksIndexed: count });
});

export const aiChat = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  let conversationId = data.conversationId;

  if (conversationId) {
    const existing = await query('SELECT id FROM ai_conversations WHERE id = $1 AND user_id = $2', [
      conversationId,
      req.user.id,
    ]);
    if (existing.rowCount === 0) throw notFound('AI conversation not found');
  } else {
    const title = data.title || data.message.slice(0, 60);
    const created = await query(
      `INSERT INTO ai_conversations (user_id, title, mode, provider_config_id, model, context_scope)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        req.user.id,
        title,
        data.mode === 'personal' ? 'personal' : 'platform',
        data.providerId || null,
        data.model || '',
        data.sourceIds.length > 0 ? 'document' : 'general',
      ]
    );
    conversationId = created.rows[0].id;
  }

  let result;
  if (data.sourceIds.length > 0) {
    result = await runRAGQuery({
      userId: req.user.id,
      prompt: data.message,
      mode: data.mode,
      providerId: data.providerId,
      model: data.model,
      sourceIds: data.sourceIds,
      feature: 'document_chat',
    });
  } else {
    const historyRes = await query(
      'SELECT role, content FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 12',
      [conversationId]
    );
    const history = historyRes.rows.reverse();

    result = await executeAITask({
      userId: req.user.id,
      mode: data.mode,
      providerId: data.providerId,
      model: data.model,
      feature: 'study_chat',
      systemPrompt:
        'You are the CAMPUS AI Study Assistant for Indian students and teachers. Provide clear, structured educational explanations, examples, and study tips.',
      messages: [...history, { role: 'user', content: data.message }],
    });
    result.citations = [];
  }

  await query(
    `INSERT INTO ai_messages (conversation_id, role, content) VALUES ($1, 'user', $2)`,
    [conversationId, data.message]
  );

  const assistantMsg = await query(
    `INSERT INTO ai_messages (conversation_id, role, content, citations, token_usage)
     VALUES ($1, 'assistant', $2, $3::jsonb, $4::jsonb)
     RETURNING *`,
    [
      conversationId,
      result.text,
      JSON.stringify(result.citations || []),
      JSON.stringify(result.usage || {}),
    ]
  );

  await query(
    `UPDATE ai_conversations SET updated_at = NOW(), mode = $1, model = $2 WHERE id = $3`,
    [result.mode, result.model, conversationId]
  );

  res.json({
    conversationId,
    message: assistantMsg.rows[0],
    providerName: result.providerName,
    providerType: result.providerType,
    model: result.model,
    usage: result.usage,
    citations: result.citations || [],
  });
});

export const summarizeNotes = asyncHandler(async (req, res) => {
  const { text, sourceIds, mode, providerId, model } = req.validatedBody;
  if (!text && sourceIds.length === 0) {
    throw badRequest('Provide note text or select indexed document sources to summarize');
  }

  if (sourceIds.length > 0 && !text) {
    const result = await runRAGQuery({
      userId: req.user.id,
      prompt: 'Provide a structured summary with key concepts, formulas/definitions, and revision bullet points from these notes.',
      mode,
      providerId,
      model,
      sourceIds,
      feature: 'summarize',
    });
    return res.json(result);
  }

  const result = await executeAITask({
    userId: req.user.id,
    mode,
    providerId,
    model,
    feature: 'summarize',
    systemPrompt:
      'Summarize the provided educational notes into clear sections: Key Takeaways, Core Concepts, and Quick Revision Points.',
    messages: [{ role: 'user', content: text }],
  });
  return res.json(result);
});

export const generateQuiz = asyncHandler(async (req, res) => {
  const { text, sourceIds, topic, questionCount, difficulty, mode, providerId, model } =
    req.validatedBody;
  if (!text && !topic && sourceIds.length === 0) {
    throw badRequest('Provide a topic, study text, or document source to generate a quiz');
  }

  const prompt = `Generate ${questionCount} ${difficulty}-difficulty multiple-choice questions (with 4 options A-D, the correct answer, and a brief explanation for each). ${
    topic ? `Topic: ${topic}.` : ''
  }`;

  if (sourceIds.length > 0) {
    const result = await runRAGQuery({
      userId: req.user.id,
      prompt: `${prompt}\nBase questions strictly on the provided notes.`,
      mode,
      providerId,
      model,
      sourceIds,
      feature: 'generate_quiz',
    });
    return res.json(result);
  }

  const result = await executeAITask({
    userId: req.user.id,
    mode,
    providerId,
    model,
    feature: 'generate_quiz',
    systemPrompt: 'You are an educational assessment generator creating accurate MCQs with answer keys.',
    messages: [{ role: 'user', content: `${prompt}\n\nReference Notes:\n${text || topic}` }],
  });
  return res.json(result);
});

export const explainTopic = asyncHandler(async (req, res) => {
  const { text, topic, mode, providerId, model } = req.validatedBody;
  const subjectText = topic || text;
  if (!subjectText) throw badRequest('Provide a topic or excerpt to explain');

  const result = await executeAITask({
    userId: req.user.id,
    mode,
    providerId,
    model,
    feature: 'explain',
    systemPrompt:
      'Explain the concept step-by-step for college/university students, including intuition, real-world analogy, and exam tips.',
    messages: [{ role: 'user', content: subjectText }],
  });
  res.json(result);
});
