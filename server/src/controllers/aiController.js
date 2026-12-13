import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../config/db.js';
import { asyncHandler, badRequest, notFound } from '../utils/errors.js';
import { executeAITask, executeAITaskStream, runRAGQuery } from '../ai/aiService.js';
import { indexDocumentChunks } from '../ai/documentRetrieval.js';
import {
  buildChatSystemPrompt,
  buildExplainSystemPrompt,
  buildQuizJsonSystemPrompt,
  buildQuizMarkdownSystemPrompt,
  buildSummarizeSystemPrompt,
  cleanAIResponseMarkdown,
  formatStructuredQuizToMarkdown,
  trimConversationHistory,
  tryParseStructuredQuiz,
} from '../ai/prompts.js';

export const aiChatSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  message: z.string().trim().min(1).max(12000),
  mode: z.enum(['auto', 'platform', 'personal']).optional().default('auto'),
  providerId: z.string().uuid().optional().nullable(),
  model: z.string().trim().max(120).optional().nullable(),
  sourceIds: z.array(z.string().uuid()).max(10).optional().default([]),
  title: z.string().trim().max(180).optional(),
  regenerate: z.boolean().optional().default(false),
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
  conversationId: z.string().uuid().optional().nullable(),
  saveToConversation: z.boolean().optional().default(false),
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

async function resolveOrCreateConversation({
  userId,
  conversationId,
  fallbackTitle,
  mode,
  providerId,
  model,
  hasSources,
}) {
  if (conversationId) {
    const existing = await query('SELECT id FROM ai_conversations WHERE id = $1 AND user_id = $2', [
      conversationId,
      userId,
    ]);
    if (existing.rowCount === 0) throw notFound('AI conversation not found');
    return conversationId;
  }

  const title = String(fallbackTitle || 'Study Chat').slice(0, 180);
  const created = await query(
    `INSERT INTO ai_conversations (user_id, title, mode, provider_config_id, model, context_scope)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      userId,
      title,
      mode === 'personal' ? 'personal' : 'platform',
      providerId || null,
      model || '',
      hasSources ? 'document' : 'general',
    ]
  );
  return created.rows[0].id;
}

async function fetchBoundedHistory(conversationId) {
  const historyRes = await query(
    'SELECT role, content FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 12',
    [conversationId]
  );
  return trimConversationHistory(historyRes.rows.reverse(), {
    maxMessages: 10,
    maxTotalChars: 12000,
  });
}

async function prepareChatHistory({ conversationId, userMessage, regenerate = false }) {
  let skipUserInsert = false;
  if (regenerate && conversationId) {
    const lastRes = await query(
      'SELECT id, role FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1',
      [conversationId]
    );
    if (lastRes.rowCount > 0 && lastRes.rows[0].role === 'assistant') {
      await query('DELETE FROM ai_messages WHERE id = $1', [lastRes.rows[0].id]);
    }
  }

  let history = await fetchBoundedHistory(conversationId);
  if (
    regenerate &&
    history.length > 0 &&
    history[history.length - 1].role === 'user' &&
    history[history.length - 1].content.trim() === String(userMessage || '').trim()
  ) {
    history = history.slice(0, -1);
    skipUserInsert = true;
  }

  return { history, skipUserInsert };
}

async function persistChatTurn({
  conversationId,
  userText,
  assistantText,
  citations = [],
  usage = {},
  mode,
  model,
  skipUserInsert = false,
}) {
  if (!skipUserInsert) {
    await query(
      `INSERT INTO ai_messages (conversation_id, role, content) VALUES ($1, 'user', $2)`,
      [conversationId, userText]
    );
  }

  const assistantMsg = await query(
    `INSERT INTO ai_messages (conversation_id, role, content, citations, token_usage)
     VALUES ($1, 'assistant', $2, $3::jsonb, $4::jsonb)
     RETURNING *`,
    [
      conversationId,
      assistantText,
      JSON.stringify(citations || []),
      JSON.stringify(usage || {}),
    ]
  );

  await query(
    `UPDATE ai_conversations SET updated_at = NOW(), mode = $1, model = $2 WHERE id = $3`,
    [mode, model, conversationId]
  );

  return assistantMsg.rows[0];
}

export const aiChat = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const conversationId = await resolveOrCreateConversation({
    userId: req.user.id,
    conversationId: data.conversationId,
    fallbackTitle: data.title || data.message.slice(0, 60),
    mode: data.mode,
    providerId: data.providerId,
    model: data.model,
    hasSources: data.sourceIds.length > 0,
  });

  const { history, skipUserInsert } = await prepareChatHistory({
    conversationId,
    userMessage: data.message,
    regenerate: data.regenerate,
  });

  let result;
  if (data.sourceIds.length > 0) {
    result = await runRAGQuery({
      userId: req.user.id,
      prompt: data.message,
      mode: data.mode,
      providerId: data.providerId,
      model: data.model,
      sourceIds: data.sourceIds,
      history,
      feature: 'document_chat',
    });
  } else {
    result = await executeAITask({
      userId: req.user.id,
      mode: data.mode,
      providerId: data.providerId,
      model: data.model,
      feature: 'study_chat',
      systemPrompt: buildChatSystemPrompt(),
      messages: [...history, { role: 'user', content: data.message }],
    });
    result.citations = [];
  }

  const assistantMsg = await persistChatTurn({
    conversationId,
    userText: data.message,
    assistantText: result.text,
    citations: result.citations,
    usage: result.usage,
    mode: result.mode,
    model: result.model,
    skipUserInsert,
  });

  res.json({
    conversationId,
    message: assistantMsg,
    providerName: result.providerName,
    providerType: result.providerType,
    model: result.model,
    usage: result.usage,
    citations: result.citations || [],
  });
});

export const aiChatStream = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const conversationId = await resolveOrCreateConversation({
    userId: req.user.id,
    conversationId: data.conversationId,
    fallbackTitle: data.title || data.message.slice(0, 60),
    mode: data.mode,
    providerId: data.providerId,
    model: data.model,
    hasSources: data.sourceIds.length > 0,
  });

  const { history, skipUserInsert } = await prepareChatHistory({
    conversationId,
    userMessage: data.message,
    regenerate: data.regenerate,
  });
  const abortController = new AbortController();

  req.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const sendEvent = (event, payload) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent('meta', { conversationId });

  try {
    let streamedText = '';
    const onDelta = (delta) => {
      streamedText += delta;
      sendEvent('delta', { delta });
    };

    let result;
    if (data.sourceIds.length > 0) {
      result = await runRAGQuery({
        userId: req.user.id,
        prompt: data.message,
        mode: data.mode,
        providerId: data.providerId,
        model: data.model,
        sourceIds: data.sourceIds,
        history,
        feature: 'document_chat',
        stream: true,
        onDelta,
        signal: abortController.signal,
      });
    } else {
      result = await executeAITaskStream({
        userId: req.user.id,
        mode: data.mode,
        providerId: data.providerId,
        model: data.model,
        feature: 'study_chat',
        systemPrompt: buildChatSystemPrompt(),
        messages: [...history, { role: 'user', content: data.message }],
        signal: abortController.signal,
        onDelta,
      });
      result.citations = [];
    }

    const finalText = result.text || cleanAIResponseMarkdown(streamedText);
    if (!abortController.signal.aborted && finalText) {
      const assistantMsg = await persistChatTurn({
        conversationId,
        userText: data.message,
        assistantText: finalText,
        citations: result.citations,
        usage: result.usage,
        mode: result.mode,
        model: result.model,
        skipUserInsert,
      });

      sendEvent('done', {
        conversationId,
        message: assistantMsg,
        providerName: result.providerName,
        providerType: result.providerType,
        model: result.model,
        usage: result.usage,
        citations: result.citations || [],
      });
    } else if (abortController.signal.aborted && streamedText.trim()) {
      const partialMsg = await persistChatTurn({
        conversationId,
        userText: data.message,
        assistantText: cleanAIResponseMarkdown(streamedText),
        citations: result.citations || [],
        usage: result.usage || {},
        mode: result.mode || 'platform',
        model: result.model || 'default',
        skipUserInsert,
      });
      sendEvent('done', {
        conversationId,
        message: partialMsg,
        aborted: true,
      });
    }
  } catch (err) {
    if (!abortController.signal.aborted) {
      const status = Number(err?.status) || 500;
      const safeMessage =
        status >= 500 && !err?.isOperational
          ? 'An unexpected error occurred while generating the response.'
          : err?.message || 'AI request failed.';
      sendEvent('error', {
        status,
        code: err?.code || 'AI_STREAM_ERROR',
        message: safeMessage,
      });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
});

export const summarizeNotes = asyncHandler(async (req, res) => {
  const { text, sourceIds, mode, providerId, model, conversationId, saveToConversation } =
    req.validatedBody;
  if (!text && sourceIds.length === 0) {
    throw badRequest('Provide note text or select indexed document sources to summarize');
  }

  let result;
  const userLabel = text
    ? `Summarize these notes:\n${text.slice(0, 1200)}${text.length > 1200 ? '...' : ''}`
    : 'Summarize my selected study notes.';

  if (sourceIds.length > 0 && !text) {
    result = await runRAGQuery({
      userId: req.user.id,
      prompt: 'Provide a structured summary with main concepts, definitions, important points, examples, and key takeaways from these notes.',
      mode,
      providerId,
      model,
      sourceIds,
      feature: 'summarize',
      systemPromptOverride: buildSummarizeSystemPrompt({ hasDocuments: true }),
    });
  } else {
    result = await executeAITask({
      userId: req.user.id,
      mode,
      providerId,
      model,
      feature: 'summarize',
      systemPrompt: buildSummarizeSystemPrompt({ hasDocuments: false }),
      messages: [{ role: 'user', content: text }],
    });
    result.citations = [];
  }

  if (saveToConversation) {
    const activeConvId = await resolveOrCreateConversation({
      userId: req.user.id,
      conversationId,
      fallbackTitle: 'Study Summary',
      mode,
      providerId,
      model,
      hasSources: sourceIds.length > 0,
    });
    const assistantMsg = await persistChatTurn({
      conversationId: activeConvId,
      userText: userLabel,
      assistantText: result.text,
      citations: result.citations,
      usage: result.usage,
      mode: result.mode,
      model: result.model,
    });
    return res.json({
      ...result,
      conversationId: activeConvId,
      message: assistantMsg,
    });
  }

  return res.json(result);
});

export const generateQuiz = asyncHandler(async (req, res) => {
  const {
    text,
    sourceIds,
    topic,
    questionCount,
    difficulty,
    mode,
    providerId,
    model,
    conversationId,
    saveToConversation,
  } = req.validatedBody;
  if (!text && !topic && sourceIds.length === 0) {
    throw badRequest('Provide a topic, study text, or document source to generate a quiz');
  }

  const hasDocuments = sourceIds.length > 0;
  const prompt = `Generate ${questionCount} ${difficulty}-difficulty multiple-choice questions (with 4 options A-D, correct answer, and explanation). ${
    topic ? `Topic: ${topic}.` : ''
  }`;
  const jsonSystemPrompt = buildQuizJsonSystemPrompt({
    questionCount,
    difficulty,
    topic,
    hasDocuments,
  });

  let result;
  if (hasDocuments) {
    result = await runRAGQuery({
      userId: req.user.id,
      prompt: `${prompt}\nBase questions strictly on the provided notes.${text ? `\nAdditional context:\n${text}` : ''}`,
      mode,
      providerId,
      model,
      sourceIds,
      feature: 'generate_quiz',
      systemPromptOverride: jsonSystemPrompt,
      responseFormat: 'json',
    });
  } else {
    result = await executeAITask({
      userId: req.user.id,
      mode,
      providerId,
      model,
      feature: 'generate_quiz',
      systemPrompt: jsonSystemPrompt,
      responseFormat: 'json',
      messages: [{ role: 'user', content: `${prompt}\n\nReference Notes:\n${text || topic}` }],
    });
    result.citations = [];
  }

  let structuredQuiz = tryParseStructuredQuiz(result.text);
  let finalText = result.text;

  if (structuredQuiz) {
    finalText = formatStructuredQuizToMarkdown(structuredQuiz);
  } else if (finalText && finalText.trim().startsWith('{')) {
    // Provider returned broken/incomplete JSON — graceful Markdown fallback
    const fallbackPrompt = buildQuizMarkdownSystemPrompt({
      questionCount,
      difficulty,
      topic,
      hasDocuments,
    });
    const fallbackRes = hasDocuments
      ? await runRAGQuery({
          userId: req.user.id,
          prompt,
          mode,
          providerId,
          model,
          sourceIds,
          feature: 'generate_quiz',
          systemPromptOverride: fallbackPrompt,
        })
      : await executeAITask({
          userId: req.user.id,
          mode,
          providerId,
          model,
          feature: 'generate_quiz',
          systemPrompt: fallbackPrompt,
          messages: [{ role: 'user', content: `${prompt}\n\nReference Notes:\n${text || topic}` }],
        });
    finalText = cleanAIResponseMarkdown(fallbackRes.text);
    result.usage = fallbackRes.usage || result.usage;
  } else {
    finalText = cleanAIResponseMarkdown(finalText);
  }

  const payload = {
    ...result,
    text: finalText,
    quiz: structuredQuiz,
  };

  if (saveToConversation) {
    const userLabel = `Generate ${questionCount} ${difficulty} MCQs${topic ? ` on ${topic}` : ''}`;
    const activeConvId = await resolveOrCreateConversation({
      userId: req.user.id,
      conversationId,
      fallbackTitle: topic ? `MCQs: ${topic}` : 'Practice MCQs',
      mode,
      providerId,
      model,
      hasSources: hasDocuments,
    });
    const assistantMsg = await persistChatTurn({
      conversationId: activeConvId,
      userText: userLabel,
      assistantText: finalText,
      citations: result.citations,
      usage: result.usage,
      mode: result.mode,
      model: result.model,
    });
    return res.json({
      ...payload,
      conversationId: activeConvId,
      message: { ...assistantMsg, quiz: structuredQuiz },
    });
  }

  return res.json(payload);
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
    systemPrompt: buildExplainSystemPrompt(),
    messages: [{ role: 'user', content: subjectText }],
  });
  res.json(result);
});
