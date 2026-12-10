import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { decryptApiKey } from '../utils/crypto.js';
import { AppError, badRequest, forbidden, notFound } from '../utils/errors.js';
import { getAIAdapter } from './aiProviderFactory.js';
import { assertModelCapabilities } from './aiCapabilities.js';
import { recordAIUsage } from './aiUsageService.js';
import { retrieveAuthorizedChunks } from './documentRetrieval.js';

export async function resolveAIConfiguration({
  userId,
  mode = 'auto',
  providerId = null,
  requestedModel = null,
  requiredCapabilities = ['text'],
}) {
  let effectiveMode = mode;
  let autoResolvedConfig = null;

  if (mode === 'auto') {
    const autoRes = await query(
      `SELECT * FROM user_ai_providers
       WHERE user_id = $1 AND is_enabled = TRUE
       ORDER BY is_default DESC, updated_at DESC
       LIMIT 1`,
      [userId]
    );
    if (autoRes.rowCount > 0) {
      effectiveMode = 'personal';
      autoResolvedConfig = autoRes.rows[0];
    } else {
      effectiveMode = 'platform';
    }
  }

  if (effectiveMode === 'personal') {
    let config = autoResolvedConfig;
    if (!config) {
      let res;
      if (providerId) {
        res = await query(
          'SELECT * FROM user_ai_providers WHERE id = $1 AND user_id = $2',
          [providerId, userId]
        );
        if (res.rowCount === 0) {
          throw notFound('Selected personal AI provider configuration was not found', 'PROVIDER_NOT_FOUND');
        }
      } else {
        res = await query(
          `SELECT * FROM user_ai_providers
           WHERE user_id = $1 AND is_enabled = TRUE
           ORDER BY is_default DESC, updated_at DESC
           LIMIT 1`,
          [userId]
        );
        if (res.rowCount === 0) {
          throw badRequest(
            'No enabled personal AI API key found. Add and enable a key under Profile → Settings → AI API Keys, or switch to Platform AI.',
            'NO_PERSONAL_AI_KEY'
          );
        }
      }
      config = res.rows[0];
    }

    if (!config.is_enabled) {
      throw badRequest(
        `Provider "${config.provider_name}" is disabled. Enable it or choose another provider.`,
        'PROVIDER_DISABLED'
      );
    }

    const model = requestedModel || config.default_model;
    const capCheck = assertModelCapabilities(config.provider_type, model, requiredCapabilities);
    if (!capCheck.compatible) {
      throw new AppError(400, capCheck.message, 'UNSUPPORTED_MODEL_CAPABILITY', {
        missing: capCheck.missing,
        suggestions: capCheck.suggestions,
      });
    }

    const apiKey = decryptApiKey(config.encrypted_api_key);
    return {
      mode: 'personal',
      providerConfigId: config.id,
      providerType: config.provider_type,
      providerName: config.provider_name,
      baseUrl: config.base_url,
      providerSettings: config.provider_settings || {},
      model,
      apiKey,
    };
  }

  // Platform AI mode (uses server Groq API key, kept generic to callers)
  const providerType = env.ai.platformProvider;
  const platformKey = env.ai.platformApiKey;
  if (!platformKey) {
    throw new AppError(
      503,
      'Default AI is not configured on the server yet. Add your API key in Profile → Settings → AI API Keys.',
      'PLATFORM_AI_NOT_CONFIGURED'
    );
  }

  const model = requestedModel || env.ai.platformModel;
  const baseUrl = env.ai.platformBaseUrl;
  const capCheck = assertModelCapabilities(providerType, model, requiredCapabilities);
  if (!capCheck.compatible) {
    throw new AppError(400, capCheck.message, 'UNSUPPORTED_MODEL_CAPABILITY', {
      missing: capCheck.missing,
      suggestions: capCheck.suggestions,
    });
  }

  return {
    mode: 'platform',
    providerConfigId: null,
    providerType,
    providerName: 'CAMPUS AI',
    baseUrl,
    providerSettings: {},
    model,
    apiKey: platformKey,
  };
}

export async function executeAITask({
  userId,
  mode = 'auto',
  providerId = null,
  model = null,
  feature = 'chat',
  systemPrompt = '',
  messages = [],
  requiredCapabilities = ['text'],
  temperature = 0.4,
  maxOutputTokens = 2048,
}) {
  // Never silently switch away from user's selected personal provider if it fails
  const resolved = await resolveAIConfiguration({
    userId,
    mode,
    providerId,
    requestedModel: model,
    requiredCapabilities,
  });

  const adapter = getAIAdapter(resolved.providerType);
  const result = await adapter.generate({
    apiKey: resolved.apiKey,
    model: resolved.model,
    baseUrl: resolved.baseUrl,
    providerName: resolved.providerName,
    providerSettings: resolved.providerSettings,
    systemPrompt,
    messages,
    temperature,
    maxOutputTokens,
  });

  await recordAIUsage({
    userId,
    providerConfigId: resolved.providerConfigId,
    mode: resolved.mode,
    providerType: resolved.providerType,
    model: result.model || resolved.model,
    feature,
    usage: result.usage,
  });

  const isPlatform = resolved.mode === 'platform';
  return {
    text: result.text,
    model: isPlatform ? 'default' : result.model || resolved.model,
    providerType: isPlatform ? 'default' : resolved.providerType,
    providerName: isPlatform ? 'Default AI' : resolved.providerName,
    mode: resolved.mode,
    usage: result.usage,
  };
}

export async function runRAGQuery({
  userId,
  prompt,
  mode = 'auto',
  providerId = null,
  model = null,
  classroomId = null,
  sourceIds = [],
  includeTeacherOnly = false,
  feature = 'document_rag',
  extraSystemInstructions = '',
}) {
  if (classroomId) {
    const memberRes = await query(
      'SELECT role FROM classroom_members WHERE classroom_id = $1 AND user_id = $2',
      [classroomId, userId]
    );
    if (memberRes.rowCount === 0) {
      throw forbidden('You must be a member of this classroom to use its AI assistant', 'NOT_CLASSROOM_MEMBER');
    }
  }

  const chunks = await retrieveAuthorizedChunks({
    userId,
    queryText: prompt,
    classroomId,
    sourceIds,
    includeTeacherOnly,
    limit: 6,
  });

  const citations = chunks.map((c, idx) => ({
    index: idx + 1,
    sourceType: c.source_type,
    sourceId: c.source_id,
    pageNumber: c.page_number,
    sectionTitle: c.section_title || `Section ${c.chunk_index + 1}`,
    excerpt: c.content.slice(0, 180),
  }));

  const contextBlock =
    chunks.length > 0
      ? chunks
          .map(
            (c, i) =>
              `[Source ${i + 1}${c.page_number ? `, Page ${c.page_number}` : ''}${
                c.section_title ? `, ${c.section_title}` : ''
              }]:\n${c.content}`
          )
          .join('\n\n')
      : 'NO_RELEVANT_AUTHORIZED_DOCUMENT_CONTENT_FOUND';

  const systemPrompt = [
    'You are the CAMPUS Educational AI Assistant.',
    'Answer clearly and accurately for students and teachers.',
    'When document excerpts are provided below, ground your answer in those excerpts and cite [Source N] references.',
    'If the requested answer is not present in the provided document excerpts, honestly state that the uploaded notes/materials do not contain that information before giving general clarification if appropriate.',
    'Never claim text was extracted from handwritten photos if no extracted text is present.',
    extraSystemInstructions,
    `\nAuthorized Document Excerpts:\n${contextBlock}`,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await executeAITask({
    userId,
    mode,
    providerId,
    model,
    feature,
    systemPrompt,
    messages: [{ role: 'user', content: prompt }],
  });

  return {
    ...response,
    citations,
    hasDocumentContext: chunks.length > 0,
  };
}
