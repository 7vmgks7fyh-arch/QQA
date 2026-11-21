/**
 * Normalize token and prompt-cache usage fields from common OpenAI-compatible gateways.
 * Cache aliases can be returned together, so cached token fields are treated as aliases
 * and the largest non-negative value is used instead of summing duplicate counters.
 */
function nonNegativeNumber(value) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function firstNumber(...values) {
  for (const value of values) {
    const n = nonNegativeNumber(value);
    if (n !== null) return n;
  }
  return 0;
}

export function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0, cachedTokens: 0, cacheReported: false };
  }

  const hasPromptTokens = nonNegativeNumber(usage.prompt_tokens) !== null;
  const inputTokens = nonNegativeNumber(usage.input_tokens)
    ?? nonNegativeNumber(usage.usageMetadata?.promptTokenCount)
    ?? nonNegativeNumber(usage.usage_metadata?.prompt_token_count);
  let promptTokens = hasPromptTokens
    ? nonNegativeNumber(usage.prompt_tokens)
    : (inputTokens ?? 0);

  const cacheReads = [
    usage.prompt_tokens_details?.cached_tokens,
    usage.prompt_tokens_details?.cache_read_tokens,
    usage.prompt_tokens_details?.cache_hit_tokens,
    usage.input_tokens_details?.cached_tokens,
    usage.input_tokens_details?.cache_read_tokens,
    usage.input_tokens_details?.cache_hit_tokens,
    usage.prompt_cache_hit_tokens,
    usage.prompt_cache_read_tokens,
    usage.cached_tokens,
    usage.cache_read_input_tokens,
    usage.cache_read_tokens,
    usage.cachedContentTokenCount,
    usage.usageMetadata?.cachedContentTokenCount,
    usage.usage_metadata?.cached_content_token_count,
    usage.usage_metadata?.input_tokens_details?.cached_tokens
  ];
  const cacheRead = cacheReads.map(nonNegativeNumber).find((n) => n !== null);
  const cacheReported = cacheRead !== undefined;
  const cachedTokens = cacheRead ?? 0;

  // Anthropic-style usage separates uncached input from cache reads/writes. OpenAI-style
  // prompt_tokens already includes these tokens, so only expand an input_tokens-only shape.
  if (!hasPromptTokens && inputTokens !== null) {
    const cacheReadTokens = nonNegativeNumber(usage.cache_read_input_tokens) ?? 0;
    const cacheWrite = nonNegativeNumber(usage.cache_creation_input_tokens)
      ?? nonNegativeNumber(usage.cache_creation?.ephemeral_5m_input_tokens)
      ?? nonNegativeNumber(usage.cache_creation?.ephemeral_1h_input_tokens)
      ?? 0;
    if (cacheReadTokens || cacheWrite) promptTokens += cacheReadTokens + cacheWrite;
  }

  const completionTokens = firstNumber(
    usage.completion_tokens,
    usage.output_tokens,
    usage.usageMetadata?.candidatesTokenCount,
    usage.usage_metadata?.candidates_token_count
  );
  const totalTokens = firstNumber(
    usage.total_tokens,
    usage.totalTokens,
    usage.usageMetadata?.totalTokenCount,
    usage.usage_metadata?.total_token_count
  ) || promptTokens + completionTokens;
  return {
    promptTokens,
    completionTokens,
    totalTokens,
    cachedTokens: Math.min(promptTokens, cachedTokens),
    cacheReported
  };
}
