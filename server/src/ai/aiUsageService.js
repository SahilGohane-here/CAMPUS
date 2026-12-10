import { query } from '../config/db.js';

const KNOWN_PRICING_PER_1M = {
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gemini-2.5-pro': { input: 1.25, output: 10.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4o': { input: 2.5, output: 10.0 },
  'claude-3-5-haiku-latest': { input: 0.8, output: 4.0 },
  'claude-3-7-sonnet-latest': { input: 3.0, output: 15.0 },
};

export function estimateUsageCost(model, usage) {
  const pricing = KNOWN_PRICING_PER_1M[model];
  if (!pricing || !usage) return null;
  const promptCost = ((usage.promptTokens || 0) / 1_000_000) * pricing.input;
  const completionCost = ((usage.completionTokens || 0) / 1_000_000) * pricing.output;
  return Number((promptCost + completionCost).toFixed(6));
}

export async function recordAIUsage({
  userId,
  providerConfigId = null,
  mode,
  providerType,
  model,
  feature,
  usage = {},
}) {
  const promptTokens = usage.promptTokens || 0;
  const completionTokens = usage.completionTokens || 0;
  const totalTokens = usage.totalTokens || promptTokens + completionTokens;
  const estimatedCost = estimateUsageCost(model, { promptTokens, completionTokens });

  await query(
    `INSERT INTO ai_provider_usage (
      user_id, provider_config_id, mode, provider_type, model, feature,
      prompt_tokens, completion_tokens, total_tokens, estimated_cost_usd
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      userId,
      providerConfigId,
      mode,
      providerType,
      model,
      feature,
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCost,
    ]
  );

  if (providerConfigId) {
    await query('UPDATE user_ai_providers SET last_used_at = NOW() WHERE id = $1', [
      providerConfigId,
    ]);
  }
}

export async function getUserAIUsageSummary(userId) {
  const res = await query(
    `SELECT provider_config_id, mode, provider_type, model,
            SUM(prompt_tokens)::int AS prompt_tokens,
            SUM(completion_tokens)::int AS completion_tokens,
            SUM(total_tokens)::int AS total_tokens,
            SUM(estimated_cost_usd) AS estimated_cost_usd,
            COUNT(*)::int AS request_count,
            MAX(created_at) AS last_used_at
     FROM ai_provider_usage
     WHERE user_id = $1
     GROUP BY provider_config_id, mode, provider_type, model
     ORDER BY MAX(created_at) DESC`,
    [userId]
  );
  return res.rows;
}
