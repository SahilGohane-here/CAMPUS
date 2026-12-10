import { safeExternalFetch, validateCustomEndpointUrl } from '../../utils/ssrf.js';
import { AppError, badRequest } from '../../utils/errors.js';

export const customProviderAdapter = {
  providerType: 'custom',

  async generate({
    apiKey,
    model,
    baseUrl,
    systemPrompt,
    messages,
    providerSettings = {},
    temperature = 0.4,
    maxOutputTokens = 2048,
    timeoutMs = 45000,
    signal = null,
  }) {
    if (!baseUrl) {
      throw badRequest('Custom endpoint URL is required', 'INVALID_ENDPOINT');
    }
    const endpoint = await validateCustomEndpointUrl(baseUrl);

    const authHeaderName = providerSettings.authHeaderName || 'Authorization';
    const authPrefix = providerSettings.authPrefix ?? 'Bearer ';
    const headers = {
      'Content-Type': 'application/json',
      ...(apiKey ? { [authHeaderName]: `${authPrefix}${apiKey}` } : {}),
    };

    const payload = {
      model,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...messages,
      ],
      temperature,
      max_tokens: maxOutputTokens,
    };

    const res = await safeExternalFetch(endpoint, {
      method: 'POST',
      validateSsrf: true,
      timeoutMs,
      signal,
      headers,
      body: JSON.stringify(payload),
    });

    const data = res.json();
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new AppError(401, 'Custom AI endpoint authentication failed.', 'AI_AUTH_ERROR');
      }
      if (res.status === 429) {
        throw new AppError(429, 'Custom AI endpoint rate limit or quota exceeded.', 'AI_QUOTA_EXCEEDED');
      }
      throw new AppError(
        res.status >= 500 ? 502 : 400,
        data?.error?.message || data?.message || `Custom endpoint returned HTTP ${res.status}`,
        'AI_PROVIDER_ERROR'
      );
    }

    const text =
      data?.choices?.[0]?.message?.content ||
      data?.output_text ||
      data?.response ||
      data?.text ||
      data?.content?.[0]?.text ||
      '';

    const usage = data?.usage || {};
    return {
      text: String(text).trim(),
      model: data?.model || model,
      usage: {
        promptTokens: usage.prompt_tokens || usage.input_tokens || 0,
        completionTokens: usage.completion_tokens || usage.output_tokens || 0,
        totalTokens: usage.total_tokens || 0,
      },
    };
  },

  async testConnection(params) {
    const result = await this.generate({
      ...params,
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      maxOutputTokens: 16,
    });
    return { ok: true, model: result.model, sample: result.text.slice(0, 60) };
  },

  async listModels() {
    return [];
  },
};
