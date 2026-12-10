import { iterateSSEEvents, safeExternalFetch, safeExternalFetchStream } from '../../utils/ssrf.js';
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

  async generate({
    apiKey,
    model,
    systemPrompt,
    messages,
    temperature = 0.4,
    maxOutputTokens = 2048,
    timeoutMs = 45000,
    signal = null,
  }) {
    const formatted = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      }));

    const res = await safeExternalFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      timeoutMs,
      signal,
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

  async *generateStream({
    apiKey,
    model,
    systemPrompt,
    messages,
    temperature = 0.4,
    maxOutputTokens = 2048,
    timeoutMs = 45000,
    signal = null,
  }) {
    const formatted = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      }));

    const res = await safeExternalFetchStream('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      timeoutMs,
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxOutputTokens,
        temperature,
        stream: true,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: formatted,
      }),
    });

    if (!res.ok) {
      let payload = null;
      try {
        payload = JSON.parse(await res.text());
      } catch {}
      throw normalizeAnthropicError(res.status, payload);
    }

    let finalModel = model;
    let promptTokens = 0;
    let completionTokens = 0;

    for await (const evt of iterateSSEEvents(res.body)) {
      let parsed;
      try {
        parsed = JSON.parse(evt.data);
      } catch {
        continue;
      }
      if (parsed?.type === 'message_start') {
        if (parsed.message?.model) finalModel = parsed.message.model;
        promptTokens = parsed.message?.usage?.input_tokens || promptTokens;
      } else if (parsed?.type === 'message_delta') {
        completionTokens = parsed.usage?.output_tokens || completionTokens;
      } else if (parsed?.type === 'content_block_delta' && parsed.delta?.type === 'text_delta') {
        const delta = parsed.delta.text || '';
        if (delta) {
          yield {
            delta,
            model: finalModel,
            usage: {
              promptTokens,
              completionTokens,
              totalTokens: promptTokens + completionTokens,
            },
          };
        }
      }
    }

    yield {
      done: true,
      model: finalModel,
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
