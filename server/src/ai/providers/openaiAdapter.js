import { safeExternalFetch } from '../../utils/ssrf.js';
import { AppError } from '../../utils/errors.js';
import { KNOWN_PROVIDER_MODELS } from '../aiCapabilities.js';

export function normalizeOpenAIError(status, payload, providerLabel = 'OpenAI') {
  const msg = payload?.error?.message || `${providerLabel} API returned HTTP ${status}`;
  const code = payload?.error?.code || '';
  if (status === 401 || status === 403) {
    return new AppError(401, `${providerLabel} authentication failed. Check your API key.`, 'AI_AUTH_ERROR');
  }
  if (status === 429 || code === 'insufficient_quota') {
    return new AppError(
      429,
      `${providerLabel} quota exceeded or rate limit reached. Check your provider billing/limits.`,
      'AI_QUOTA_EXCEEDED'
    );
  }
  if (status === 404 || code === 'model_not_found') {
    return new AppError(400, `Unsupported or unavailable model on ${providerLabel}: ${msg}`, 'AI_UNSUPPORTED_MODEL');
  }
  if (status >= 500) {
    return new AppError(502, `${providerLabel} service is temporarily unavailable.`, 'AI_PROVIDER_DOWN');
  }
  return new AppError(400, msg, 'AI_PROVIDER_ERROR');
}

export async function runOpenAICompatibleChat({
  baseUrl,
  apiKey,
  model,
  systemPrompt,
  messages,
  temperature = 0.4,
  maxOutputTokens = 2048,
  extraHeaders = {},
  validateSsrf = false,
  providerLabel = 'OpenAI',
}) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const endpoint = normalizedBase.endsWith('/chat/completions')
    ? normalizedBase
    : `${normalizedBase}/chat/completions`;

  const formattedMessages = [];
  if (systemPrompt) {
    formattedMessages.push({ role: 'system', content: systemPrompt });
  }
  for (const m of messages) {
    formattedMessages.push({ role: m.role, content: m.content });
  }

  const res = await safeExternalFetch(endpoint, {
    method: 'POST',
    validateSsrf,
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages: formattedMessages,
      temperature,
      max_tokens: maxOutputTokens,
    }),
  });

  const data = res.json();
  if (!res.ok) {
    throw normalizeOpenAIError(res.status, data, providerLabel);
  }

  const text = data?.choices?.[0]?.message?.content?.trim() || '';
  const usage = data?.usage || {};
  return {
    text,
    model: data?.model || model,
    usage: {
      promptTokens: usage.prompt_tokens || 0,
      completionTokens: usage.completion_tokens || 0,
      totalTokens: usage.total_tokens || 0,
    },
  };
}

export const openaiAdapter = {
  providerType: 'openai',

  async generate(params) {
    return runOpenAICompatibleChat({
      ...params,
      baseUrl: 'https://api.openai.com/v1',
      validateSsrf: false,
      providerLabel: 'OpenAI',
    });
  },

  async testConnection({ apiKey, model }) {
    const result = await this.generate({
      apiKey,
      model,
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      maxOutputTokens: 16,
    });
    return { ok: true, model: result.model, sample: result.text.slice(0, 60) };
  },

  async listModels({ apiKey }) {
    try {
      const res = await safeExternalFetch('https://api.openai.com/v1/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        timeoutMs: 12000,
      });
      if (!res.ok) return KNOWN_PROVIDER_MODELS.openai;
      const data = res.json();
      const models = (data?.data || [])
        .filter((m) => m.id.startsWith('gpt-') || m.id.startsWith('o1') || m.id.startsWith('o3') || m.id.startsWith('o4'))
        .slice(0, 25)
        .map((m) => ({ id: m.id, label: m.id }));
      return models.length > 0 ? models : KNOWN_PROVIDER_MODELS.openai;
    } catch {
      return KNOWN_PROVIDER_MODELS.openai;
    }
  },
};
