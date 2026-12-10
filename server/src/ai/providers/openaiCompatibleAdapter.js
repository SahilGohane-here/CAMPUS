import { runOpenAICompatibleChat, runOpenAICompatibleChatStream } from './openaiAdapter.js';
import { safeExternalFetch, validateCustomEndpointUrl } from '../../utils/ssrf.js';
import { badRequest } from '../../utils/errors.js';

export const openaiCompatibleAdapter = {
  providerType: 'openai_compatible',

  async generate(params) {
    if (!params.baseUrl) {
      throw badRequest('Base URL is required for OpenAI-compatible providers', 'INVALID_ENDPOINT');
    }
    const cleanUrl = await validateCustomEndpointUrl(params.baseUrl);
    return runOpenAICompatibleChat({
      ...params,
      baseUrl: cleanUrl,
      validateSsrf: true,
      providerLabel: params.providerName || 'OpenAI-Compatible Provider',
    });
  },

  async *generateStream(params) {
    if (!params.baseUrl) {
      throw badRequest('Base URL is required for OpenAI-compatible providers', 'INVALID_ENDPOINT');
    }
    const cleanUrl = await validateCustomEndpointUrl(params.baseUrl);
    yield* runOpenAICompatibleChatStream({
      ...params,
      baseUrl: cleanUrl,
      validateSsrf: true,
      providerLabel: params.providerName || 'OpenAI-Compatible Provider',
    });
  },

  async testConnection({ apiKey, model, baseUrl, providerName }) {
    const result = await this.generate({
      apiKey,
      model,
      baseUrl,
      providerName,
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      maxOutputTokens: 16,
    });
    return { ok: true, model: result.model, sample: result.text.slice(0, 60) };
  },

  async listModels({ apiKey, baseUrl }) {
    if (!baseUrl) return [];
    try {
      const cleanUrl = await validateCustomEndpointUrl(baseUrl);
      const endpoint = `${cleanUrl.replace(/\/+$/, '')}/models`;
      const res = await safeExternalFetch(endpoint, {
        method: 'GET',
        validateSsrf: true,
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
        timeoutMs: 10000,
      });
      if (!res.ok) return [];
      const data = res.json();
      return (data?.data || []).slice(0, 40).map((m) => ({ id: m.id, label: m.id }));
    } catch {
      return [];
    }
  },
};
