import { geminiAdapter } from './providers/geminiAdapter.js';
import { openaiAdapter } from './providers/openaiAdapter.js';
import { anthropicAdapter } from './providers/anthropicAdapter.js';
import { openaiCompatibleAdapter } from './providers/openaiCompatibleAdapter.js';
import { customProviderAdapter } from './providers/customProviderAdapter.js';
import { badRequest } from '../utils/errors.js';

const ADAPTERS = {
  gemini: geminiAdapter,
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  openai_compatible: openaiCompatibleAdapter,
  custom: customProviderAdapter,
};

let overrideAdapters = null;

export function setAdapterOverridesForTest(overrides) {
  overrideAdapters = overrides || null;
}

export function getAIAdapter(providerType) {
  if (overrideAdapters && overrideAdapters[providerType]) {
    return overrideAdapters[providerType];
  }
  const adapter = ADAPTERS[providerType];
  if (!adapter) {
    throw badRequest(`Unsupported AI provider type: ${providerType}`, 'UNSUPPORTED_PROVIDER');
  }
  return adapter;
}

export function listSupportedProviderTypes() {
  return [
    { type: 'gemini', label: 'Google Gemini', requiresBaseUrl: false },
    { type: 'openai', label: 'OpenAI', requiresBaseUrl: false },
    { type: 'anthropic', label: 'Anthropic Claude', requiresBaseUrl: false },
    { type: 'openai_compatible', label: 'OpenAI-Compatible API (Groq, OpenRouter, Together, etc.)', requiresBaseUrl: true },
    { type: 'custom', label: 'Custom HTTPS AI Endpoint', requiresBaseUrl: true },
  ];
}
