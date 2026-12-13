import { iterateSSEEvents, safeExternalFetch, safeExternalFetchStream } from '../../utils/ssrf.js';
import { AppError } from '../../utils/errors.js';
import { KNOWN_PROVIDER_MODELS } from '../aiCapabilities.js';

function normalizeGeminiError(status, payload) {
  const msg = payload?.error?.message || `Gemini API returned HTTP ${status}`;
  if (status === 400 && msg.toLowerCase().includes('api key')) {
    return new AppError(401, 'Invalid Google Gemini API key.', 'AI_AUTH_ERROR');
  }
  if (status === 401 || status === 403) {
    return new AppError(401, 'Google Gemini authentication failed. Check your API key.', 'AI_AUTH_ERROR');
  }
  if (status === 404) {
    return new AppError(400, `Unsupported or unknown Gemini model: ${msg}`, 'AI_UNSUPPORTED_MODEL');
  }
  if (status === 429) {
    return new AppError(429, 'Google Gemini quota or rate limit exceeded.', 'AI_QUOTA_EXCEEDED');
  }
  if (status >= 500) {
    return new AppError(502, 'Google Gemini service is temporarily unavailable.', 'AI_PROVIDER_DOWN');
  }
  return new AppError(400, msg, 'AI_PROVIDER_ERROR');
}

export const geminiAdapter = {
  providerType: 'gemini',

  async generate({
    apiKey,
    model,
    systemPrompt,
    messages,
    temperature = 0.4,
    maxOutputTokens = 2048,
    responseFormat = null,
    timeoutMs = 45000,
    signal = null,
  }) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const body = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens,
        ...(responseFormat === 'json' ? { responseMimeType: 'application/json' } : {}),
      },
      ...(systemPrompt
        ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
        : {}),
    };

    const res = await safeExternalFetch(endpoint, {
      method: 'POST',
      timeoutMs,
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    });

    const data = res.json();
    if (!res.ok) {
      throw normalizeGeminiError(res.status, data);
    }

    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    const usageMeta = data?.usageMetadata || {};
    return {
      text,
      model,
      usage: {
        promptTokens: usageMeta.promptTokenCount || 0,
        completionTokens: usageMeta.candidatesTokenCount || 0,
        totalTokens: usageMeta.totalTokenCount || 0,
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
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:streamGenerateContent?alt=sse`;

    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const body = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens,
      },
      ...(systemPrompt
        ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
        : {}),
    };

    const res = await safeExternalFetchStream(endpoint, {
      method: 'POST',
      timeoutMs,
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      let payload = null;
      try {
        payload = JSON.parse(await res.text());
      } catch {}
      throw normalizeGeminiError(res.status, payload);
    }

    let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    for await (const evt of iterateSSEEvents(res.body)) {
      let parsed;
      try {
        parsed = JSON.parse(evt.data);
      } catch {
        continue;
      }
      const usageMeta = parsed?.usageMetadata;
      if (usageMeta) {
        usage = {
          promptTokens: usageMeta.promptTokenCount || 0,
          completionTokens: usageMeta.candidatesTokenCount || 0,
          totalTokens: usageMeta.totalTokenCount || 0,
        };
      }
      const delta = parsed?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (delta) {
        yield { delta, model, usage };
      }
    }

    yield { done: true, model, usage };
  },

  async testConnection({ apiKey, model }) {
    const result = await this.generate({
      apiKey,
      model,
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      maxOutputTokens: 16,
    });
    return { ok: true, model, sample: result.text.slice(0, 60) };
  },

  async listModels({ apiKey }) {
    try {
      const res = await safeExternalFetch(
        'https://generativelanguage.googleapis.com/v1beta/models',
        {
          method: 'GET',
          headers: { 'x-goog-api-key': apiKey },
          timeoutMs: 12000,
        }
      );
      if (!res.ok) return KNOWN_PROVIDER_MODELS.gemini;
      const data = res.json();
      const models = (data?.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => ({
          id: m.name.replace(/^models\//, ''),
          label: m.displayName || m.name.replace(/^models\//, ''),
        }));
      return models.length > 0 ? models : KNOWN_PROVIDER_MODELS.gemini;
    } catch {
      return KNOWN_PROVIDER_MODELS.gemini;
    }
  },
};
