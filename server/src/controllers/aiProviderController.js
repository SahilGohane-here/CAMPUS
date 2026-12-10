import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { decryptApiKey, encryptApiKey, maskApiKey } from '../utils/crypto.js';
import { validateCustomEndpointUrl } from '../utils/ssrf.js';
import { asyncHandler, badRequest, notFound } from '../utils/errors.js';
import { getAIAdapter, listSupportedProviderTypes } from '../ai/aiProviderFactory.js';
import { KNOWN_PROVIDER_MODELS } from '../ai/aiCapabilities.js';
import { getUserAIUsageSummary } from '../ai/aiUsageService.js';

export const createProviderSchema = z.object({
  providerType: z.enum(['gemini', 'openai', 'anthropic', 'openai_compatible', 'custom']),
  providerName: z.string().trim().min(1).max(80),
  apiKey: z.string().trim().min(4).max(500),
  baseUrl: z.string().trim().max(500).optional().default(''),
  defaultModel: z.string().trim().min(1).max(120),
  providerSettings: z.record(z.any()).optional().default({}),
  isEnabled: z.boolean().optional().default(true),
  isDefault: z.boolean().optional().default(false),
});

export const updateProviderSchema = z.object({
  providerName: z.string().trim().min(1).max(80).optional(),
  apiKey: z.string().trim().min(4).max(500).optional(),
  baseUrl: z.string().trim().max(500).optional(),
  defaultModel: z.string().trim().min(1).max(120).optional(),
  providerSettings: z.record(z.any()).optional(),
  isEnabled: z.boolean().optional(),
});

function sanitizeProviderRow(row) {
  return {
    id: row.id,
    providerType: row.provider_type,
    providerName: row.provider_name,
    keyMask: row.key_mask,
    baseUrl: row.base_url || '',
    defaultModel: row.default_model,
    providerSettings: row.provider_settings || {},
    isEnabled: row.is_enabled,
    isDefault: row.is_default,
    connectionStatus: row.connection_status,
    lastTestError: row.last_test_error || '',
    lastTestedAt: row.last_tested_at,
    lastUsedAt: row.last_used_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const getAICatalog = asyncHandler(async (req, res) => {
  res.json({
    providers: listSupportedProviderTypes(),
    modelsByProvider: KNOWN_PROVIDER_MODELS,
    platformAi: {
      available: Boolean(env.ai.platformApiKey),
    },
  });
});

export const listMyAIProviders = asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT * FROM user_ai_providers WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`,
    [req.user.id]
  );
  const usage = (await getUserAIUsageSummary(req.user.id)).map((row) =>
    row.mode === 'platform'
      ? { ...row, provider_type: 'default', model: 'Default AI' }
      : row
  );

  res.json({
    providers: rows.rows.map(sanitizeProviderRow),
    usage,
    platformAi: {
      available: Boolean(env.ai.platformApiKey),
    },
  });
});

export const createAIProvider = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  let cleanBaseUrl = data.baseUrl || '';

  if (data.providerType === 'openai_compatible' || data.providerType === 'custom') {
    cleanBaseUrl = await validateCustomEndpointUrl(cleanBaseUrl);
  }

  const encryptedKey = encryptApiKey(data.apiKey);
  const keyMask = maskApiKey(data.apiKey);

  const created = await withTransaction(async (client) => {
    if (data.isDefault) {
      await client.query('UPDATE user_ai_providers SET is_default = FALSE WHERE user_id = $1', [
        req.user.id,
      ]);
    }

    const existingCount = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM user_ai_providers WHERE user_id = $1',
      [req.user.id]
    );
    const shouldBeDefault = data.isDefault || existingCount.rows[0].cnt === 0;

    const ins = await client.query(
      `INSERT INTO user_ai_providers (
        user_id, provider_type, provider_name, encrypted_api_key, key_mask,
        base_url, default_model, provider_settings, is_enabled, is_default
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
      RETURNING *`,
      [
        req.user.id,
        data.providerType,
        data.providerName,
        encryptedKey,
        keyMask,
        cleanBaseUrl,
        data.defaultModel,
        JSON.stringify(data.providerSettings || {}),
        data.isEnabled,
        shouldBeDefault,
      ]
    );
    return ins.rows[0];
  });

  res.status(201).json({ provider: sanitizeProviderRow(created) });
});

export const updateAIProvider = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const data = req.validatedBody;

  const existingRes = await query('SELECT * FROM user_ai_providers WHERE id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  if (existingRes.rowCount === 0) throw notFound('AI provider configuration not found');
  const existing = existingRes.rows[0];

  let cleanBaseUrl = data.baseUrl !== undefined ? data.baseUrl : existing.base_url;
  if (
    data.baseUrl !== undefined &&
    (existing.provider_type === 'openai_compatible' || existing.provider_type === 'custom')
  ) {
    cleanBaseUrl = await validateCustomEndpointUrl(cleanBaseUrl);
  }

  const encryptedKey = data.apiKey ? encryptApiKey(data.apiKey) : existing.encrypted_api_key;
  const keyMask = data.apiKey ? maskApiKey(data.apiKey) : existing.key_mask;

  const updated = await query(
    `UPDATE user_ai_providers
     SET provider_name = COALESCE($1, provider_name),
         encrypted_api_key = $2,
         key_mask = $3,
         base_url = $4,
         default_model = COALESCE($5, default_model),
         provider_settings = COALESCE($6::jsonb, provider_settings),
         is_enabled = COALESCE($7, is_enabled),
         connection_status = CASE WHEN $8::boolean THEN 'untested' ELSE connection_status END,
         updated_at = NOW()
     WHERE id = $9 AND user_id = $10
     RETURNING *`,
    [
      data.providerName ?? null,
      encryptedKey,
      keyMask,
      cleanBaseUrl,
      data.defaultModel ?? null,
      data.providerSettings ? JSON.stringify(data.providerSettings) : null,
      data.isEnabled ?? null,
      Boolean(data.apiKey || data.baseUrl !== undefined),
      id,
      req.user.id,
    ]
  );

  res.json({ provider: sanitizeProviderRow(updated.rows[0]) });
});

export const deleteAIProvider = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const del = await query('DELETE FROM user_ai_providers WHERE id = $1 AND user_id = $2 RETURNING id', [
    id,
    req.user.id,
  ]);
  if (del.rowCount === 0) throw notFound('AI provider configuration not found');
  res.json({ deleted: true });
});

export const setDefaultAIProvider = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM user_ai_providers WHERE id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  if (existing.rowCount === 0) throw notFound('AI provider configuration not found');

  await withTransaction(async (client) => {
    await client.query('UPDATE user_ai_providers SET is_default = FALSE WHERE user_id = $1', [
      req.user.id,
    ]);
    await client.query(
      'UPDATE user_ai_providers SET is_default = TRUE, updated_at = NOW() WHERE id = $1',
      [id]
    );
  });

  res.json({ defaultProviderId: id });
});

export const testSavedAIProvider = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM user_ai_providers WHERE id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  if (existingRes.rowCount === 0) throw notFound('AI provider configuration not found');
  const config = existingRes.rows[0];

  const apiKey = decryptApiKey(config.encrypted_api_key);
  const adapter = getAIAdapter(config.provider_type);

  try {
    const result = await adapter.testConnection({
      apiKey,
      model: req.body?.model || config.default_model,
      baseUrl: config.base_url,
      providerName: config.provider_name,
      providerSettings: config.provider_settings || {},
    });

    const updated = await query(
      `UPDATE user_ai_providers
       SET connection_status = 'connected', last_test_error = '', last_tested_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    res.json({
      success: true,
      result,
      provider: sanitizeProviderRow(updated.rows[0]),
    });
  } catch (err) {
    const safeError = String(err.message || 'Connection test failed').replace(apiKey, '***');
    const updated = await query(
      `UPDATE user_ai_providers
       SET connection_status = 'failed', last_test_error = $1, last_tested_at = NOW(), updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [safeError.slice(0, 400), id]
    );

    res.status(err.statusCode || 400).json({
      success: false,
      error: { code: err.code || 'CONNECTION_FAILED', message: safeError },
      provider: sanitizeProviderRow(updated.rows[0]),
    });
  }
});

export const testDraftAIProvider = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  let cleanBaseUrl = data.baseUrl || '';
  if (data.providerType === 'openai_compatible' || data.providerType === 'custom') {
    cleanBaseUrl = await validateCustomEndpointUrl(cleanBaseUrl);
  }

  const adapter = getAIAdapter(data.providerType);
  try {
    const result = await adapter.testConnection({
      apiKey: data.apiKey,
      model: data.defaultModel,
      baseUrl: cleanBaseUrl,
      providerName: data.providerName,
      providerSettings: data.providerSettings || {},
    });
    res.json({ success: true, result });
  } catch (err) {
    const safeError = String(err.message || 'Connection test failed').replace(data.apiKey, '***');
    res.status(err.statusCode || 400).json({
      success: false,
      error: { code: err.code || 'CONNECTION_FAILED', message: safeError },
    });
  }
});

export const fetchProviderModels = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM user_ai_providers WHERE id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  if (existingRes.rowCount === 0) throw notFound('AI provider configuration not found');
  const config = existingRes.rows[0];

  const apiKey = decryptApiKey(config.encrypted_api_key);
  const adapter = getAIAdapter(config.provider_type);
  const models = adapter.listModels
    ? await adapter.listModels({ apiKey, baseUrl: config.base_url })
    : [];

  res.json({ models: models || [] });
});
