export const KNOWN_PROVIDER_MODELS = {
  gemini: [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      capabilities: { text: true, images: true, documents: true, streaming: true, json: true, maxContext: 1000000 },
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      capabilities: { text: true, images: true, documents: true, streaming: true, json: true, maxContext: 1000000 },
    },
    {
      id: 'gemini-2.0-flash',
      label: 'Gemini 2.0 Flash',
      capabilities: { text: true, images: true, documents: true, streaming: true, json: true, maxContext: 1000000 },
    },
  ],
  openai: [
    {
      id: 'gpt-4o-mini',
      label: 'GPT-4o mini',
      capabilities: { text: true, images: true, documents: false, streaming: true, json: true, maxContext: 128000 },
    },
    {
      id: 'gpt-4o',
      label: 'GPT-4o',
      capabilities: { text: true, images: true, documents: false, streaming: true, json: true, maxContext: 128000 },
    },
    {
      id: 'o3-mini',
      label: 'o3-mini',
      capabilities: { text: true, images: false, documents: false, streaming: true, json: true, maxContext: 200000 },
    },
  ],
  anthropic: [
    {
      id: 'claude-3-7-sonnet-latest',
      label: 'Claude 3.7 Sonnet',
      capabilities: { text: true, images: true, documents: true, streaming: true, json: false, maxContext: 200000 },
    },
    {
      id: 'claude-3-5-haiku-latest',
      label: 'Claude 3.5 Haiku',
      capabilities: { text: true, images: true, documents: false, streaming: true, json: false, maxContext: 200000 },
    },
  ],
  openai_compatible: [
    {
      id: 'openai/gpt-oss-120b',
      label: 'Groq GPT-OSS 120B',
      capabilities: { text: true, images: false, documents: false, streaming: true, json: true, maxContext: 131072 },
    },
    {
      id: 'openai/gpt-oss-20b',
      label: 'Groq GPT-OSS 20B',
      capabilities: { text: true, images: false, documents: false, streaming: true, json: true, maxContext: 131072 },
    },
    {
      id: 'llama-3.1-8b-instant',
      label: 'Groq Llama 3.1 8B Instant',
      capabilities: { text: true, images: false, documents: false, streaming: true, json: true, maxContext: 131072 },
    },
    {
      id: 'qwen/qwen3-32b',
      label: 'Groq Qwen3 32B',
      capabilities: { text: true, images: false, documents: false, streaming: true, json: true, maxContext: 131072 },
    },
  ],
  custom: [],
};

export function getModelCapabilities(providerType, modelId) {
  const catalog = KNOWN_PROVIDER_MODELS[providerType] || [];
  const match = catalog.find((m) => m.id === modelId);
  if (match) return match.capabilities;

  const lower = String(modelId || '').toLowerCase();
  if (lower.includes('embed') || lower.includes('embedding')) {
    return { text: false, images: false, documents: false, streaming: false, json: false, embeddings: true, maxContext: 8192 };
  }
  if (lower.includes('o1-mini') || lower.includes('o3-mini') || lower.includes('instruct')) {
    return { text: true, images: false, documents: false, streaming: true, json: true, maxContext: 32000 };
  }
  return {
    text: true,
    images: providerType === 'gemini' || lower.includes('vision') || lower.includes('4o') || lower.includes('claude-3'),
    documents: providerType === 'gemini',
    streaming: providerType !== 'custom',
    json: providerType === 'gemini' || providerType === 'openai' || providerType === 'openai_compatible',
    maxContext: 32000,
  };
}

export function assertModelCapabilities(providerType, modelId, requiredCapabilities = []) {
  const caps = getModelCapabilities(providerType, modelId);
  const missing = requiredCapabilities.filter((cap) => !caps[cap]);
  if (missing.length === 0) return { compatible: true, capabilities: caps };

  const suggestions = (KNOWN_PROVIDER_MODELS[providerType] || [])
    .filter((m) => requiredCapabilities.every((cap) => m.capabilities[cap]))
    .map((m) => m.id);

  return {
    compatible: false,
    capabilities: caps,
    missing,
    suggestions,
    message: `Model "${modelId}" does not support required capability: ${missing.join(', ')}.${
      suggestions.length > 0 ? ` Compatible models for ${providerType}: ${suggestions.join(', ')}.` : ''
    }`,
  };
}
