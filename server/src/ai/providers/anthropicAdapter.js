import { safeExternalFetch } from '../../utils/ssrf.js';
import { AppError } from '../../utils/errors.js';
import { KNOWN_PROVIDER_MODELS } from '../aiCapabilities.js';

function normalizeAnthropicError(status, payload) {
  const msg = payload?.error?.message || `Anthropic API returned HTTP ${status}`;
  if (status === 401 || status === 403) {
    return new AppError(401, 'Anthropic authentication failed. Check your API key.', 'AI_AUTH_ERROR');
  }
  if (status === 404) {
    return new AppError(400, `Unsupported Anthropic model: ${msg}`, 'AI_UNSUPPORTED_MODEL');
  }
  if (status === 429) {
    return new AppError(429, 'Anthropic rate limit or credit limit exceeded.', 'AI_QUOTA_EXCEEDED');
  }
  if (status >= 500) {
    return new AppError(502, 'Anthropic service is temporarily unavailable.', 'AI_PROVIDER_DOWN');
  }
  return new AppError(400, msg, 'AI_PROVIDER_ERROR');
}

export const anthropicAdapter = {
  providerType: 'anthropic',

  async generate({ apiKey, model, systemPrompt, messages, temperature = 0.4, maxOutputTokens = 2048 }) {
    const formatted = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      }));

    const res = await safeExternalFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxOutputTokens,
        temperature,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: formatted,
      }),
    });

    const data = res.json();
    if (!res.ok) {
      throw normalizeAnthropicError(res.status, data);
    }

    const text = (data?.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    const usage = data?.usage || {};
    const promptTokens = usage.input_tokens || 0;
    const completionTokens = usage.output_tokens || 0;
    return {
      text,
      model: data?.model || model,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
    };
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

  async listModels() {
    return KNOWN_PROVIDER_MODELS.anthropic;
  },
};
