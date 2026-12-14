/**
 * Tests for computeCost() — @diabolicallabs/llm-pricing.
 *
 * Covers:
 * - Every provider with a representative model
 * - Anthropic prompt cache math (5-min ephemeral write + read)
 * - Gemini long-context tier branching (≤200k vs >200k)
 * - Deprecated alias resolution (deepseek-chat, deepseek-reasoner) with structured log event
 * - Unknown model → zero cost, isPartial = true
 * - Override pricing table behavior
 * - Reasoning model isPartial flag (o-series)
 * - sonar-deep-research partialCostCoverage flag
 * - Date-strip fallback for dated model IDs (e.g. gpt-5.4-mini-2026-03-17)
 * - Warn-once behavior for unknown/deprecated/date-strip warns
 * - New model rows: claude-opus-4-5, gpt-5.4-nano, gpt-4o
 * - gemini-3.1-pro (bare, non-preview) confirmed phantom (2026-08-18) → unknown model
 *
 * Diagnostic capture: tests inject a PricingLogger via setPricingLogger() that
 * pushes events into `warnCalls`. Assertions match on the stable event names
 * exported by the package (pricing_deprecated_alias, pricing_date_strip_fallback,
 * pricing_unknown_model) instead of brittle log-string substrings.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { _resetWarnSetsForTesting, computeCost } from './compute.js';
import { setPricingLogger } from './logger.js';
import { DEFAULT_PRICING_TABLE } from './table.js';
import type { LlmUsage, PricingTable } from './types.js';

interface CapturedWarn {
  event: string;
  data: Record<string, unknown>;
}

let warnCalls: CapturedWarn[] = [];

beforeEach(() => {
  warnCalls = [];
  setPricingLogger({
    warn: (event, data) => {
      warnCalls.push({ event, data });
    },
  });
  // Reset module-level warn-once Sets so each test can assert on first-warn behavior
  // independently. Without this, warn Sets accumulate across tests in the same process.
  _resetWarnSetsForTesting();
});

afterEach(() => {
  setPricingLogger(null);
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function basicUsage(
  inputTokens: number,
  outputTokens: number,
  overrides: Partial<LlmUsage> = {}
): LlmUsage {
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    ...overrides,
  };
}

/** Round to 6 decimal places to avoid floating-point noise in assertions. */
function round(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

// ---------------------------------------------------------------------------
// Anthropic
// ---------------------------------------------------------------------------

describe('computeCost — Anthropic', () => {
  it('claude-sonnet-4-6: basic input + output', () => {
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-sonnet-4-6' });

    // Input: 1M × $3.00/1M = $3.00
    // Output: 0.5M × $15.00/1M = $7.50
    expect(cost.input).toBeCloseTo(3.0, 5);
    expect(cost.output).toBeCloseTo(7.5, 5);
    expect(cost.cacheRead).toBe(0);
    expect(cost.cacheWrite).toBe(0);
    expect(round(cost.total)).toBe(10.5);
    expect(cost.currency).toBe('USD');
    expect(cost.isPartial).toBe(false);
  });

  it('claude-opus-4-7: basic pricing at higher rate', () => {
    const usage = basicUsage(100_000, 100_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-opus-4-7' });

    // Input: 0.1M × $5.00 = $0.50
    // Output: 0.1M × $25.00 = $2.50
    expect(cost.input).toBeCloseTo(0.5, 5);
    expect(cost.output).toBeCloseTo(2.5, 5);
    expect(round(cost.total)).toBe(3.0);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-sonnet-4-6: with 5-min cache write (cacheCreationTokens)', () => {
    const usage = basicUsage(100_000, 50_000, { cacheCreationTokens: 200_000 });
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-sonnet-4-6' });

    // Input: 0.1M × $3.00 = $0.30
    // Output: 0.05M × $15.00 = $0.75
    // Cache write: 0.2M × $3.75/1M = $0.75
    expect(cost.input).toBeCloseTo(0.3, 5);
    expect(cost.output).toBeCloseTo(0.75, 5);
    expect(cost.cacheWrite).toBeCloseTo(0.75, 5);
    expect(cost.cacheRead).toBe(0);
    expect(round(cost.total)).toBe(1.8);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-sonnet-4-6: with cache read (cacheReadTokens)', () => {
    const usage = basicUsage(50_000, 30_000, { cacheReadTokens: 500_000 });
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-sonnet-4-6' });

    // Input: 0.05M × $3.00 = $0.15
    // Output: 0.03M × $15.00 = $0.45
    // Cache read: 0.5M × $0.30/1M = $0.15
    expect(cost.input).toBeCloseTo(0.15, 5);
    expect(cost.output).toBeCloseTo(0.45, 5);
    expect(cost.cacheRead).toBeCloseTo(0.15, 5);
    expect(cost.cacheWrite).toBe(0);
    expect(round(cost.total)).toBe(0.75);
  });

  it('claude-sonnet-4-6: with both cache write and read', () => {
    const usage = basicUsage(100_000, 50_000, {
      cacheCreationTokens: 200_000,
      cacheReadTokens: 300_000,
    });
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-sonnet-4-6' });

    // Input: 0.1M × $3.00 = $0.30
    // Output: 0.05M × $15.00 = $0.75
    // CacheWrite: 0.2M × $3.75 = $0.75
    // CacheRead: 0.3M × $0.30 = $0.09
    expect(round(cost.total)).toBeCloseTo(0.3 + 0.75 + 0.75 + 0.09, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-haiku-4-5: lowest Anthropic tier', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-haiku-4-5' });

    // Input: $1.00, Output: $5.00
    expect(cost.input).toBeCloseTo(1.0, 5);
    expect(cost.output).toBeCloseTo(5.0, 5);
    expect(round(cost.total)).toBe(6.0);
  });
});

// ---------------------------------------------------------------------------
// OpenAI
// ---------------------------------------------------------------------------

describe('computeCost — OpenAI', () => {
  it('gpt-5.5: standard input + output', () => {
    // 250K prompt tokens stays under the 272K long-context threshold (2026-10-04).
    const usage = basicUsage(250_000, 200_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.5' });

    // Input: 0.25M × $5.00 = $1.25
    // Output: 0.2M × $30.00 = $6.00
    expect(cost.input).toBeCloseTo(1.25, 5);
    expect(cost.output).toBeCloseTo(6.0, 5);
    expect(round(cost.total)).toBe(7.25);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.5: with cache read', () => {
    // 100K + 150K cache read = 250K prompt tokens, under the 272K long-context threshold.
    const usage = basicUsage(100_000, 50_000, { cacheReadTokens: 150_000 });
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.5' });

    // CacheRead: 0.15M × $0.50 = $0.075
    expect(cost.cacheRead).toBeCloseTo(0.075, 5);
  });

  it('gpt-4.1: mid-tier model', () => {
    const usage = basicUsage(500_000, 500_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-4.1' });

    // Input: 0.5M × $2.00 = $1.00
    // Output: 0.5M × $8.00 = $4.00
    expect(round(cost.total)).toBe(5.0);
    expect(cost.isPartial).toBe(false);
  });

  it('o3: isPartial = true due to invisible reasoning tokens', () => {
    const usage = basicUsage(100_000, 50_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'o3' });

    // o3: Input $2.00/1M, Output $8.00/1M (includes invisible reasoning)
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(0.4, 5);
    expect(cost.isPartial).toBe(true); // hasInvisibleReasoningTokens
  });

  it('o4-mini: isPartial = true due to invisible reasoning tokens', () => {
    const usage = basicUsage(100_000, 100_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'o4-mini' });

    // o4-mini: Input $1.10/1M, Output $4.40/1M
    expect(cost.input).toBeCloseTo(0.11, 5);
    expect(cost.output).toBeCloseTo(0.44, 5);
    expect(cost.isPartial).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Gemini — long-context branching
// ---------------------------------------------------------------------------

describe('computeCost — Gemini long-context branching', () => {
  it('gemini-3.1-pro-preview: short context (≤200k) uses standard rates', () => {
    const usage = basicUsage(100_000, 50_000); // well under 200k threshold
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-3.1-pro-preview' });

    // Short-context: Input $2.00/1M, Output $12.00/1M
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(0.6, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-3.1-pro-preview: long context (>200k) uses elevated rates', () => {
    const usage = basicUsage(250_000, 100_000); // over 200k threshold
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-3.1-pro-preview' });

    // Long-context: Input $4.00/1M, Output $18.00/1M
    expect(cost.input).toBeCloseTo(1.0, 5); // 0.25M × $4.00
    expect(cost.output).toBeCloseTo(1.8, 5); // 0.1M × $18.00
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-3.1-pro-preview: exactly at threshold (200k) uses standard rates', () => {
    const usage = basicUsage(200_000, 50_000); // exactly at threshold — NOT above
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-3.1-pro-preview' });

    // inputTokens > 200_000 is false for exactly 200_000 — uses standard rates
    expect(cost.input).toBeCloseTo(0.4, 5); // 0.2M × $2.00
    expect(cost.output).toBeCloseTo(0.6, 5); // 0.05M × $12.00
  });

  it('gemini-3.1-pro-preview: long context with cache read', () => {
    const usage = basicUsage(300_000, 100_000, { cacheReadTokens: 50_000 });
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-3.1-pro-preview' });

    // Long-context cache read: 0.05M × $0.40 = $0.02
    expect(cost.cacheRead).toBeCloseTo(0.02, 5);
  });

  it('gemini-2.5-pro: shut down 2026-12-01, bills at gemini-3.8-flash rates with no long-context step', () => {
    const usage = basicUsage(300_000, 100_000);
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-2.5-pro' });

    // Routed to gemini-3.8-flash since 2026-12-01: Input $0.75/1M, Output $3.75/1M.
    // The longContext* fields equal the base rates, so >200K input changes nothing.
    expect(cost.input).toBeCloseTo(0.225, 5);
    expect(cost.output).toBeCloseTo(0.375, 5);
    expect(DEFAULT_PRICING_TABLE.gemini['gemini-2.5-pro']?.deprecatedAliasFor).toBe(
      'gemini-3.8-flash'
    );
  });

  it('gemini-2.5-flash: flat pricing regardless of input size', () => {
    const usage = basicUsage(500_000, 500_000);
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-2.5-flash' });

    // Flat: Input $0.30/1M, Output $2.50/1M — no tiered pricing
    expect(cost.input).toBeCloseTo(0.15, 5);
    expect(cost.output).toBeCloseTo(1.25, 5);
    expect(cost.isPartial).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// DeepSeek — deprecated aliases
// ---------------------------------------------------------------------------

describe('computeCost — DeepSeek deprecated alias resolution', () => {
  it('deepseek-flash: canonical ID, no warning (off-peak baseline rate, 2026-10-04)', () => {
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-flash' });

    // Input: 1M × $0.15 = $0.15
    // Output: 0.5M × $0.60 = $0.30
    expect(cost.input).toBeCloseTo(0.15, 5);
    expect(cost.output).toBeCloseTo(0.3, 5);
    expect(cost.isPartial).toBe(false);
    expect(warnCalls.filter((w) => w.event === 'pricing_deprecated_alias')).toHaveLength(0);
  });

  it('deepseek-v4-flash: legacy name re-pointed to deepseek-flash, stored at the Flash rate', () => {
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-v4-flash' });

    // Legacy name is billed at the Flash price: $0.15 in / $0.60 out per 1M.
    expect(cost.input).toBeCloseTo(0.15, 5);
    expect(cost.output).toBeCloseTo(0.3, 5);
    expect(cost.isPartial).toBe(false);
    // Row carries deprecatedAliasFor, so resolving it emits the alias warning once.
    const depWarnings = warnCalls.filter((w) => w.event === 'pricing_deprecated_alias');
    expect(depWarnings).toHaveLength(1);
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(depWarnings[0]?.data['deprecatedAliasFor']).toBe('deepseek-flash');
  });

  it('deepseek-chat: emits deprecation warning, returns its own stored historical rates (retired 2026-07-24, historical only)', () => {
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-chat' });

    // deepseek-chat retains its own historical stored rate ($0.14/$0.28) — computeCost()
    // does not dynamically resolve through deprecatedAliasFor to v4-flash's live rate.
    expect(cost.input).toBeCloseTo(0.14, 5);
    expect(cost.output).toBeCloseTo(0.14, 5);
    // Deprecation warning must be emitted
    const depWarnings = warnCalls.filter((w) => w.event === 'pricing_deprecated_alias');
    expect(depWarnings.length).toBeGreaterThan(0);
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(depWarnings[0]?.data['model']).toBe('deepseek-chat');
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(depWarnings[0]?.data['deprecatedAliasFor']).toBe('deepseek-flash');
  });

  it('deepseek-reasoner: emits deprecation warning, returns its own stored historical rates (retired 2026-07-24, historical only)', () => {
    const usage = basicUsage(500_000, 200_000);
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-reasoner' });

    expect(cost.input).toBeCloseTo(0.07, 5); // 0.5M × $0.14 (own historical stored rate)
    expect(cost.output).toBeCloseTo(0.056, 5); // 0.2M × $0.28
    const depWarnings = warnCalls.filter((w) => w.event === 'pricing_deprecated_alias');
    expect(depWarnings.length).toBeGreaterThan(0);
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(depWarnings[0]?.data['model']).toBe('deepseek-reasoner');
  });

  it('deepseek-v4-pro: canonical ID, off-peak baseline rate (2026-08-18)', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-v4-pro' });

    // Off-peak baseline: Input $0.66/1M, Output $1.98/1M
    expect(cost.input).toBeCloseTo(0.66, 5);
    expect(cost.output).toBeCloseTo(1.98, 5);
    expect(cost.isPartial).toBe(false);
    expect(warnCalls.filter((w) => w.event === 'pricing_deprecated_alias')).toHaveLength(0);
  });

  it('deepseek-flash: with server-side cache read', () => {
    const usage = basicUsage(500_000, 200_000, { cacheReadTokens: 500_000 });
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-flash' });

    // CacheRead: 0.5M × $0.003 = $0.0015
    expect(cost.cacheRead).toBeCloseTo(0.0015, 6);
  });
});

// ---------------------------------------------------------------------------
// Perplexity
// ---------------------------------------------------------------------------

describe('computeCost — Perplexity', () => {
  it('sonar: basic cost', () => {
    const usage = basicUsage(500_000, 300_000);
    const cost = computeCost({ usage, provider: 'perplexity', model: 'sonar' });

    // Agent API rate (repriced 2026-11-14)
    // Input: 0.5M × $0.25 = $0.125
    // Output: 0.3M × $2.50 = $0.75
    expect(cost.input).toBeCloseTo(0.125, 5);
    expect(cost.output).toBeCloseTo(0.75, 5);
    expect(cost.total).toBeCloseTo(0.875, 5);
    expect(cost.isPartial).toBe(true);
  });

  it('sonar-pro: higher rate', () => {
    const usage = basicUsage(100_000, 50_000);
    const cost = computeCost({ usage, provider: 'perplexity', model: 'sonar-pro' });

    // Input: 0.1M × $3.00 = $0.30
    // Output: 0.05M × $15.00 = $0.75
    expect(round(cost.total)).toBe(1.05);
    expect(cost.isPartial).toBe(true);
  });

  it('sonar-deep-research: isPartial = true', () => {
    const usage = basicUsage(100_000, 50_000);
    const cost = computeCost({ usage, provider: 'perplexity', model: 'sonar-deep-research' });

    // Token cost computable, but citation/search/reasoning fees are not
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(0.4, 5);
    expect(cost.isPartial).toBe(true); // partialCostCoverage
  });

  it('sonar: isPartial = true by design, token-cost total unchanged', () => {
    const usage = basicUsage(500_000, 300_000);
    const cost = computeCost({ usage, provider: 'perplexity', model: 'sonar' });

    // Per-request fees are not modeled; flag is set, token total is not altered
    expect(cost.isPartial).toBe(true);
    expect(cost.total).toBeCloseTo(0.875, 5);
  });

  it('sonar-reasoning-pro: standard cost', () => {
    const usage = basicUsage(200_000, 100_000);
    const cost = computeCost({ usage, provider: 'perplexity', model: 'sonar-reasoning-pro' });

    // Input: 0.2M × $2.00 = $0.40
    // Output: 0.1M × $8.00 = $0.80
    expect(round(cost.total)).toBe(1.2);
    expect(cost.isPartial).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Unknown model
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// xAI
// ---------------------------------------------------------------------------

describe('computeCost — xAI', () => {
  it('grok-4.5: resolves under provider xai at base (sub-200k) tier', () => {
    // Base-tier rates: input $2.00/1M, output $6.00/1M. Kept under the 200k
    // longContextThreshold — the tier branch keys off usage.inputTokens
    // (see compute.ts `isLongContext`), so 1M+1M input tokens would actually
    // trip the long-context branch below, not stay at base rate.
    const usage = basicUsage(100_000, 100_000);
    const cost = computeCost({ usage, provider: 'xai', model: 'grok-4.5' });

    expect(cost.input).toBeCloseTo(0.2, 5); // 0.1M x $2.00
    expect(cost.output).toBeCloseTo(0.6, 5); // 0.1M x $6.00
    expect(cost.isPartial).toBe(false);
    expect(warnCalls.some((w) => w.event === 'pricing_unknown_model')).toBe(false);
  });

  it('grok-4.5: long context (>200k input) uses elevated rates — 1M+1M returns $16.00', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'xai', model: 'grok-4.5' });

    // Long-context: Input $4.00/1M, Output $12.00/1M -> 1M x $4 + 1M x $12 = $16.00
    expect(cost.input).toBeCloseTo(4, 5);
    expect(cost.output).toBeCloseTo(12, 5);
    expect(cost.total).toBeCloseTo(16, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('grok-4.6: resolves under provider xai at base (sub-200k) tier, same headline rate as grok-4.5', () => {
    const usage = basicUsage(100_000, 100_000);
    const cost = computeCost({ usage, provider: 'xai', model: 'grok-4.6' });

    expect(cost.input).toBeCloseTo(0.2, 5); // 0.1M x $2.00
    expect(cost.output).toBeCloseTo(0.6, 5); // 0.1M x $6.00
    expect(cost.isPartial).toBe(false);
    expect(warnCalls.some((w) => w.event === 'pricing_unknown_model')).toBe(false);
  });

  it('grok-4.6: cache-read rate is higher than grok-4.5 (+67%) — 100k cached tokens returns $0.05', () => {
    // CHANGED from 1M cached tokens: the long-context threshold now compares TOTAL prompt tokens
    // (inputTokens + cache tokens), so 1M cached tokens correctly take the long-context tier.
    // 100k stays under the 200k threshold and still exercises the base-tier cache-read rate.
    const usage = basicUsage(0, 0, { cacheReadTokens: 100_000 });
    const cost = computeCost({ usage, provider: 'xai', model: 'grok-4.6' });

    expect(cost.cacheRead).toBeCloseTo(0.05, 5); // 0.1M x $0.50
  });

  it('grok-4.6: long context (>200k input) uses elevated rates — 1M+1M returns $16.00', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'xai', model: 'grok-4.6' });

    // Long-context: Input $4.00/1M, Output $12.00/1M -> 1M x $4 + 1M x $12 = $16.00
    expect(cost.input).toBeCloseTo(4, 5);
    expect(cost.output).toBeCloseTo(12, 5);
    expect(cost.total).toBeCloseTo(16, 5);
    expect(cost.isPartial).toBe(false);
  });
});

describe('computeCost — unknown model', () => {
  it('returns zero cost with isPartial = true and emits warning', () => {
    const usage = basicUsage(100_000, 50_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-nonexistent-9000' });

    expect(cost.input).toBe(0);
    expect(cost.output).toBe(0);
    expect(cost.cacheRead).toBe(0);
    expect(cost.cacheWrite).toBe(0);
    expect(cost.total).toBe(0);
    expect(cost.isPartial).toBe(true);
    expect(warnCalls.some((w) => w.event === 'pricing_unknown_model')).toBe(true);
  });

  it('unknown provider also returns zero + warning', () => {
    const usage = basicUsage(100_000, 50_000);
    // Cast to satisfy types — runtime behavior is what we're testing
    const cost = computeCost({
      usage,
      provider: 'unknown-provider' as never,
      model: 'some-model',
    });

    expect(cost.total).toBe(0);
    expect(cost.isPartial).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Consumer override
// ---------------------------------------------------------------------------

describe('computeCost — pricing override', () => {
  it('uses custom pricing table when provided', () => {
    const customTable: PricingTable = {
      ...DEFAULT_PRICING_TABLE,
      anthropic: {
        'claude-sonnet-4-6': {
          inputPer1M: 99.0, // obviously custom
          outputPer1M: 199.0,
          verifiedAt: '2026-01-01',
          sourceUrl: 'custom',
        },
      },
    };

    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({
      usage,
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      pricingTable: customTable,
    });

    expect(cost.input).toBeCloseTo(99.0, 5);
    expect(cost.output).toBeCloseTo(99.5, 5);
  });

  it('falls back to default table when no override', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-sonnet-4-6' });

    expect(cost.input).toBeCloseTo(3.0, 5);
    expect(cost.output).toBeCloseTo(15.0, 5);
  });
});

// ---------------------------------------------------------------------------
// Zero token edge cases
// ---------------------------------------------------------------------------

describe('computeCost — zero tokens', () => {
  it('handles zero input and output tokens gracefully', () => {
    const usage = basicUsage(0, 0);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-sonnet-4-6' });

    expect(cost.input).toBe(0);
    expect(cost.output).toBe(0);
    expect(cost.total).toBe(0);
    expect(cost.isPartial).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// DEFAULT_PRICING_TABLE integrity checks
// ---------------------------------------------------------------------------

describe('DEFAULT_PRICING_TABLE integrity', () => {
  it('has a versionedAt ISO date string', () => {
    expect(DEFAULT_PRICING_TABLE.versionedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('all model records have required fields', () => {
    const providers = ['anthropic', 'openai', 'gemini', 'deepseek', 'perplexity', 'xai'] as const;
    for (const provider of providers) {
      const models = DEFAULT_PRICING_TABLE[provider];
      for (const [modelId, record] of Object.entries(models)) {
        expect(record.inputPer1M, `${provider}/${modelId} missing inputPer1M`).toBeTypeOf('number');
        expect(record.outputPer1M, `${provider}/${modelId} missing outputPer1M`).toBeTypeOf(
          'number'
        );
        expect(record.verifiedAt, `${provider}/${modelId} missing verifiedAt`).toBeTypeOf('string');
        expect(record.sourceUrl, `${provider}/${modelId} missing sourceUrl`).toBeTypeOf('string');
        // All prices must be non-negative
        expect(record.inputPer1M, `${provider}/${modelId} inputPer1M < 0`).toBeGreaterThanOrEqual(
          0
        );
        expect(record.outputPer1M, `${provider}/${modelId} outputPer1M < 0`).toBeGreaterThanOrEqual(
          0
        );
      }
    }
  });

  it('Anthropic cache write rates are consistent with multipliers', () => {
    // cacheWritePer1M should be 1.25× inputPer1M
    // cacheWrite1hPer1M should be 2× inputPer1M
    const { anthropic } = DEFAULT_PRICING_TABLE;
    for (const [model, record] of Object.entries(anthropic)) {
      if (record.cacheWritePer1M !== undefined) {
        const expectedWrite = Math.round(record.inputPer1M * 1.25 * 1000) / 1000;
        const actualWrite = Math.round(record.cacheWritePer1M * 1000) / 1000;
        expect(actualWrite, `${model} cacheWritePer1M should be 1.25× input`).toBeCloseTo(
          expectedWrite,
          2
        );
      }
      if (record.cacheWrite1hPer1M !== undefined) {
        const expectedWrite1h = Math.round(record.inputPer1M * 2.0 * 1000) / 1000;
        const actualWrite1h = Math.round(record.cacheWrite1hPer1M * 1000) / 1000;
        expect(actualWrite1h, `${model} cacheWrite1hPer1M should be 2× input`).toBeCloseTo(
          expectedWrite1h,
          2
        );
      }
    }
  });

  it('deprecated aliases point to canonical models', () => {
    const { deepseek } = DEFAULT_PRICING_TABLE;
    expect(deepseek['deepseek-chat']?.deprecatedAliasFor).toBe('deepseek-flash');
    expect(deepseek['deepseek-reasoner']?.deprecatedAliasFor).toBe('deepseek-flash');
    expect(deepseek['deepseek-v4-flash']?.deprecatedAliasFor).toBe('deepseek-flash');
    // Canonical models must exist
    expect(deepseek['deepseek-flash']).toBeDefined();
    expect(deepseek['deepseek-flash']?.deprecatedAliasFor).toBeUndefined();
    expect(deepseek['deepseek-v4-pro']).toBeDefined();
  });

  it('Gemini long-context models have paired threshold + rate fields', () => {
    const { gemini } = DEFAULT_PRICING_TABLE;
    // gemini-2.5-pro left this list 2026-12-14: it now bills flat at gemini-3.8-flash rates.
    const tieredModels = ['gemini-3.1-pro-preview'];
    for (const model of tieredModels) {
      const record = gemini[model];
      expect(record?.longContextThreshold, `${model} missing longContextThreshold`).toBeDefined();
      expect(record?.longContextInputPer1M, `${model} missing longContextInputPer1M`).toBeDefined();
      expect(
        record?.longContextOutputPer1M,
        `${model} missing longContextOutputPer1M`
      ).toBeDefined();
      expect(
        record?.longContextInputPer1M ?? 0,
        `${model} long-context input should be higher than standard`
      ).toBeGreaterThan(record?.inputPer1M ?? 0);
    }
  });

  it('gpt-6-astra has paired long-context threshold + rate fields, elevated over standard', () => {
    const record = DEFAULT_PRICING_TABLE.openai['gpt-6-astra'];
    expect(record?.longContextThreshold).toBe(272000);
    expect(record?.longContextInputPer1M).toBeGreaterThan(record?.inputPer1M ?? 0);
    expect(record?.longContextOutputPer1M).toBeGreaterThan(record?.outputPer1M ?? 0);
    expect(record?.longContextCacheReadPer1M).toBeGreaterThan(record?.cacheReadPer1M ?? 0);
  });
});

// ---------------------------------------------------------------------------
// Date-strip fallback
// ---------------------------------------------------------------------------

describe('computeCost — date-strip fallback', () => {
  it('gpt-5.4-mini-2026-03-17: resolves to gpt-5.4-mini pricing (the prod leak case)', () => {
    // This is the exact model ID GEOAudit's afterCall hook receives from the
    // OpenAI Responses API. Before this fix, it returned { total: 0, isPartial: true }.
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.4-mini-2026-03-17' });

    // gpt-5.4-mini: Input $0.75/1M, Output $4.50/1M
    expect(cost.input).toBeCloseTo(0.75, 5);
    expect(cost.output).toBeCloseTo(2.25, 5);
    expect(cost.total).toBeGreaterThan(0);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.4-mini-2026-03-17: emits date-strip fallback warn', () => {
    const usage = basicUsage(100_000, 50_000);
    computeCost({ usage, provider: 'openai', model: 'gpt-5.4-mini-2026-03-17' });

    const fallbackWarns = warnCalls.filter((w) => w.event === 'pricing_date_strip_fallback');
    expect(fallbackWarns).toHaveLength(1);
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(fallbackWarns[0]?.data['model']).toBe('gpt-5.4-mini-2026-03-17');
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(fallbackWarns[0]?.data['alias']).toBe('gpt-5.4-mini');
    // biome-ignore lint/complexity/useLiteralKeys: TS noPropertyAccessFromIndexSignature requires bracket access on Record<string, unknown>
    expect(fallbackWarns[0]?.data['provider']).toBe('openai');
  });

  it('claude-opus-4-7-20251101: strips -YYYYMMDD suffix, resolves to claude-opus-4-7', () => {
    const usage = basicUsage(100_000, 100_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-opus-4-7-20251101' });

    // claude-opus-4-7: Input $5.00/1M, Output $25.00/1M
    expect(cost.input).toBeCloseTo(0.5, 5);
    expect(cost.output).toBeCloseTo(2.5, 5);
    expect(cost.total).toBeGreaterThan(0);
    expect(cost.isPartial).toBe(false);
    // Date-strip warn should fire
    expect(warnCalls.some((w) => w.event === 'pricing_date_strip_fallback')).toBe(true);
  });

  it('claude-haiku-4-5-20251001: exact match wins, fallback never fires', () => {
    // This dated ID IS in the table as an explicit entry — exact match must win.
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-haiku-4-5-20251001' });

    // claude-haiku-4-5: Input $1.00/1M, Output $5.00/1M
    expect(cost.input).toBeCloseTo(1.0, 5);
    expect(cost.output).toBeCloseTo(5.0, 5);
    expect(cost.total).toBeGreaterThan(0);
    expect(cost.isPartial).toBe(false);
    // No date-strip fallback warn — exact match path
    expect(warnCalls.some((w) => w.event === 'pricing_date_strip_fallback')).toBe(false);
  });

  it('unknown-model-2026-01-01: strips to unknown-model, still not found → zero cost', () => {
    const usage = basicUsage(100_000, 50_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'unknown-model-2026-01-01' });

    expect(cost.total).toBe(0);
    expect(cost.isPartial).toBe(true);
    // Unknown model warn fires, not date-strip warn (alias also misses)
    expect(warnCalls.some((w) => w.event === 'pricing_unknown_model')).toBe(true);
    expect(warnCalls.some((w) => w.event === 'pricing_date_strip_fallback')).toBe(false);
  });

  it('deepseek-v4-flash: no date suffix, exact match, no fallback attempted', () => {
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'deepseek', model: 'deepseek-v4-flash' });

    expect(cost.total).toBeGreaterThan(0);
    expect(cost.isPartial).toBe(false);
    expect(warnCalls.some((w) => w.event === 'pricing_date_strip_fallback')).toBe(false);
    expect(warnCalls.some((w) => w.event === 'pricing_unknown_model')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Warn-once behavior
// ---------------------------------------------------------------------------

describe('computeCost — warn-once for repeated calls', () => {
  it('unknown model: warn fires exactly once across multiple calls', () => {
    // beforeEach already installed an injected logger that captures into warnCalls.
    const usage = basicUsage(100_000, 50_000);
    computeCost({ usage, provider: 'openai', model: 'gpt-unknown-9999' });
    computeCost({ usage, provider: 'openai', model: 'gpt-unknown-9999' });
    computeCost({ usage, provider: 'openai', model: 'gpt-unknown-9999' });

    const unknownWarns = warnCalls.filter((w) => w.event === 'pricing_unknown_model');
    expect(unknownWarns).toHaveLength(1);
  });

  it('date-strip fallback: warn fires exactly once for the same dated model ID', () => {
    const usage = basicUsage(100_000, 50_000);
    computeCost({ usage, provider: 'openai', model: 'gpt-5.4-mini-2026-03-17' });
    computeCost({ usage, provider: 'openai', model: 'gpt-5.4-mini-2026-03-17' });
    computeCost({ usage, provider: 'openai', model: 'gpt-5.4-mini-2026-03-17' });

    const fallbackWarns = warnCalls.filter((w) => w.event === 'pricing_date_strip_fallback');
    expect(fallbackWarns).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// New model pricing rows — gpt-5.1/5.2/5.3 family (patch 2, 2026-05-18)
// ---------------------------------------------------------------------------

describe('computeCost — gpt-5.1/5.2/5.3 family (patch 2)', () => {
  it('gpt-5.1: correct input/output/cacheRead pricing', () => {
    const usage = basicUsage(1_000_000, 500_000, { cacheReadTokens: 1_000_000 });
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.1' });

    // Input: 1M × $1.25 = $1.25
    // Output: 0.5M × $10.00 = $5.00
    // CacheRead: 1M × $0.125 = $0.125
    expect(cost.input).toBeCloseTo(1.25, 5);
    expect(cost.output).toBeCloseTo(5.0, 5);
    expect(cost.cacheRead).toBeCloseTo(0.125, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.1-2025-11-13: date-strip fallback resolves to gpt-5.1 pricing', () => {
    // A real dated variant returned by the OpenAI Responses API.
    // date-strip fallback should strip -2025-11-13 and match gpt-5.1.
    const usage = basicUsage(1_000_000, 500_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.1-2025-11-13' });

    // Same rates as gpt-5.1
    expect(cost.input).toBeCloseTo(1.25, 5);
    expect(cost.output).toBeCloseTo(5.0, 5);
    expect(cost.total).toBeGreaterThan(0);
    expect(cost.isPartial).toBe(false);
    // Date-strip warn must fire
    expect(warnCalls.some((w) => w.event === 'pricing_date_strip_fallback')).toBe(true);
  });

  it('gpt-5.1-codex-mini: lowest gpt-5.1 tier', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.1-codex-mini' });

    // Input: $0.25/1M, Output: $2.00/1M
    expect(cost.input).toBeCloseTo(0.25, 5);
    expect(cost.output).toBeCloseTo(2.0, 5);
    expect(round(cost.total)).toBe(2.25);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.2: same rates as gpt-5.3-chat-latest and gpt-5.3-codex', () => {
    const usage = basicUsage(1_000_000, 500_000);
    const c52 = computeCost({ usage, provider: 'openai', model: 'gpt-5.2' });
    const c53chat = computeCost({ usage, provider: 'openai', model: 'gpt-5.3-chat-latest' });
    const c53codex = computeCost({ usage, provider: 'openai', model: 'gpt-5.3-codex' });

    // Input: 1M × $1.75 = $1.75, Output: 0.5M × $14.00 = $7.00
    expect(c52.input).toBeCloseTo(1.75, 5);
    expect(c52.output).toBeCloseTo(7.0, 5);
    expect(c52.total).toBeCloseTo(c53chat.total, 5);
    expect(c52.total).toBeCloseTo(c53codex.total, 5);
    expect(c52.isPartial).toBe(false);
  });

  it('gpt-5.2-pro: premium tier with highest output rate', () => {
    const usage = basicUsage(100_000, 100_000, { cacheReadTokens: 100_000 });
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.2-pro' });

    // Input: 0.1M × $21.00 = $2.10
    // Output: 0.1M × $168.00 = $16.80
    // CacheRead: no published rate (cacheReadPer1M removed 2026-10-04) — falls back to 0.
    expect(cost.input).toBeCloseTo(2.1, 5);
    expect(cost.output).toBeCloseTo(16.8, 5);
    expect(cost.cacheRead).toBe(0);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.2-codex: same rates as gpt-5.2', () => {
    const usage = basicUsage(500_000, 200_000);
    const c52 = computeCost({ usage, provider: 'openai', model: 'gpt-5.2' });
    const c52codex = computeCost({ usage, provider: 'openai', model: 'gpt-5.2-codex' });

    expect(c52.total).toBeCloseTo(c52codex.total, 5);
  });
});

// ---------------------------------------------------------------------------
// New model pricing rows — smoke tests
// ---------------------------------------------------------------------------

describe('computeCost — new model rows (patch 1)', () => {
  it('claude-opus-4-5: correct pricing (same tier as claude-opus-4-7)', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'anthropic', model: 'claude-opus-4-5' });

    // Input: $5.00/1M, Output: $25.00/1M
    expect(cost.input).toBeCloseTo(5.0, 5);
    expect(cost.output).toBeCloseTo(25.0, 5);
    expect(round(cost.total)).toBe(30.0);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.4-nano: lowest OpenAI tier pricing', () => {
    const usage = basicUsage(1_000_000, 1_000_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-5.4-nano' });

    // Input: $0.20/1M, Output: $1.25/1M
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(1.25, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-4o: mid-tier pricing with cache read', () => {
    const usage = basicUsage(1_000_000, 500_000, { cacheReadTokens: 500_000 });
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-4o' });

    // Input: 1M × $2.50 = $2.50
    // Output: 0.5M × $10.00 = $5.00
    // CacheRead: 0.5M × $1.25 = $0.625
    expect(cost.input).toBeCloseTo(2.5, 5);
    expect(cost.output).toBeCloseTo(5.0, 5);
    expect(cost.cacheRead).toBeCloseTo(0.625, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-3.1-pro (bare, non-preview): confirmed phantom → unknown model, zero cost', () => {
    // gemini-3.1-pro (without -preview) was never actually shipped by Google — only
    // gemini-3.1-pro-preview exists. Verified 2026-08-18 against
    // ai.google.dev/gemini-api/docs/models (see research file cited in the brief).
    // The pricing entry has been removed from pricing/table.json; this model now
    // behaves like any other unknown model.
    const usage = basicUsage(100_000, 50_000);
    const cost = computeCost({ usage, provider: 'gemini', model: 'gemini-3.1-pro' });

    expect(cost.input).toBe(0);
    expect(cost.output).toBe(0);
    expect(cost.total).toBe(0);
    expect(cost.isPartial).toBe(true);
    expect(warnCalls.some((w) => w.event === 'pricing_unknown_model')).toBe(true);
  });

  it('o3-mini: reasoning model, isPartial = true', () => {
    const usage = basicUsage(100_000, 100_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'o3-mini' });

    // Input: $1.10/1M, Output: $4.40/1M
    expect(cost.input).toBeCloseTo(0.11, 5);
    expect(cost.output).toBeCloseTo(0.44, 5);
    expect(cost.isPartial).toBe(true); // hasInvisibleReasoningTokens
  });

  it('o1: reasoning model, isPartial = true, with cache read', () => {
    const usage = basicUsage(100_000, 50_000, { cacheReadTokens: 200_000 });
    const cost = computeCost({ usage, provider: 'openai', model: 'o1' });

    // Input: $15.00/1M, Output: $60.00/1M, CacheRead: $7.50/1M
    expect(cost.input).toBeCloseTo(1.5, 5);
    expect(cost.output).toBeCloseTo(3.0, 5);
    expect(cost.cacheRead).toBeCloseTo(1.5, 5);
    expect(cost.isPartial).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// New model pricing rows — Claude 5 family + GPT-5.6 tiers + Gemini 3.6 (2026-07-25)
// ---------------------------------------------------------------------------

describe('computeCost — new model rows (2026-07-25 drift-check reconciliation)', () => {
  const oneMillionEach = basicUsage(1_000_000, 1_000_000);

  it('claude-fable-5: resolves and totals $60.00 for 1M in + 1M out', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-fable-5',
    });

    // Input: 1M × $10.00 = $10.00, Output: 1M × $50.00 = $50.00
    expect(cost.input).toBeCloseTo(10.0, 5);
    expect(cost.output).toBeCloseTo(50.0, 5);
    expect(round(cost.total)).toBe(60.0);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-opus-5: resolves, same tier as claude-opus-4-8', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-opus-5',
    });

    expect(cost.input).toBeCloseTo(5.0, 5);
    expect(cost.output).toBeCloseTo(25.0, 5);
    expect(round(cost.total)).toBe(30.0);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-sonnet-5: resolves and totals $12.00 for 1M in + 1M out (permanent $2/$10 rate, 2026-08-18)', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-sonnet-5',
    });

    // Anthropic cancelled the planned 2026-08-31 increase to $3/$15 — $2/$10 is now
    // the permanent standard rate. Input: 1M × $2.00 = $2.00, Output: 1M × $10.00 = $10.00
    expect(cost.input).toBeCloseTo(2.0, 5);
    expect(cost.output).toBeCloseTo(10.0, 5);
    expect(round(cost.total)).toBe(12.0);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-mythos-5: resolves, same tier as claude-fable-5', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-mythos-5',
    });

    expect(cost.input).toBeCloseTo(10.0, 5);
    expect(cost.output).toBeCloseTo(50.0, 5);
    expect(round(cost.total)).toBe(60.0);
    expect(cost.isPartial).toBe(false);
  });

  it('gpt-5.6-sol: standard 5.00/30.00 since 2026-12-01 (promo 4.00/20.00 ended 2026-11-30), isPartial (invisible reasoning)', () => {
    // 100K each (under the 272K long-context threshold added 2026-10-04); 1M would bill 2x/1.5x.
    const cost = computeCost({
      usage: basicUsage(100_000, 100_000),
      provider: 'openai',
      model: 'gpt-5.6-sol',
    });

    // Input: 0.1M × $5.00 = $0.50, Output: 0.1M × $30.00 = $3.00
    // 4.00/20.00 was a promotional rate that ended 2026-11-30; 5.00/30.00 is the standard
    // rate on developers.openai.com/api/docs/pricing (price book ledger, 2026-12-14).
    expect(cost.input).toBeCloseTo(0.5, 5);
    expect(cost.output).toBeCloseTo(3.0, 5);
    expect(round(cost.total)).toBe(3.5);
    expect(cost.isPartial).toBe(true); // hasInvisibleReasoningTokens
  });

  it('gpt-5.6-terra: resolves, mid tier of the 5.6 family (corrected 2026-08-18, was 25% overpriced)', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 100_000),
      provider: 'openai',
      model: 'gpt-5.6-terra',
    });

    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(1.2, 5);
    expect(cost.isPartial).toBe(true);
  });

  it('gpt-5.6-luna: resolves, lowest tier of the 5.6 family (corrected 2026-08-18, was 5x overpriced)', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 100_000),
      provider: 'openai',
      model: 'gpt-5.6-luna',
    });

    expect(cost.input).toBeCloseTo(0.02, 5);
    expect(cost.output).toBeCloseTo(0.12, 5);
    expect(cost.isPartial).toBe(true);
  });

  it('gemini-3.6-flash: resolves at flat rate, no long-context tier', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'gemini',
      model: 'gemini-3.6-flash',
    });

    expect(cost.input).toBeCloseTo(0.75, 5);
    expect(cost.output).toBeCloseTo(3.75, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-3.7-flash: resolves at flat rate, no long-context tier', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'gemini',
      model: 'gemini-3.7-flash',
    });

    expect(cost.input).toBeCloseTo(0.75, 5);
    expect(cost.output).toBeCloseTo(3.75, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-3.8-flash: resolves at flat rate, no long-context tier', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });

    expect(cost.input).toBeCloseTo(0.75, 5);
    expect(cost.output).toBeCloseTo(3.75, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-3.5-flash-lite: resolves at flat rate', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    });

    expect(cost.input).toBeCloseTo(0.3, 5);
    expect(cost.output).toBeCloseTo(2.5, 5);
    expect(cost.isPartial).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// New model rows — 2026-09-05 flagship-tier refresh
// ---------------------------------------------------------------------------

describe('computeCost — new model rows (2026-09-05 flagship-tier refresh)', () => {
  const oneMillionEach = basicUsage(1_000_000, 1_000_000);

  it('claude-fable-5-1: resolves and totals $60.00 for 1M in + 1M out, same tier as claude-fable-5', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-fable-5-1',
    });

    expect(cost.input).toBeCloseTo(10.0, 5);
    expect(cost.output).toBeCloseTo(50.0, 5);
    expect(round(cost.total)).toBe(60.0);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-fable-5-1: cache read is 0.25/1M (0.025x input, NOT the standard 0.1x multiplier)', () => {
    const { anthropic } = DEFAULT_PRICING_TABLE;
    expect(anthropic['claude-fable-5-1']?.cacheReadPer1M).toBe(0.25);

    const cost = computeCost({
      usage: basicUsage(0, 0, { cacheReadTokens: 1_000_000 }),
      provider: 'anthropic',
      model: 'claude-fable-5-1',
    });
    expect(cost.total).toBeCloseTo(0.25, 5);
  });

  it('claude-mythos-5-1: resolves, same tier as claude-fable-5-1 including the cache-read anomaly', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-mythos-5-1',
    });

    expect(cost.input).toBeCloseTo(10.0, 5);
    expect(cost.output).toBeCloseTo(50.0, 5);
    expect(round(cost.total)).toBe(60.0);
    expect(DEFAULT_PRICING_TABLE.anthropic['claude-mythos-5-1']?.cacheReadPer1M).toBe(0.25);
  });

  it('gpt-5: resolves and totals $11.25 for 1M in + 1M out', () => {
    const cost = computeCost({ usage: oneMillionEach, provider: 'openai', model: 'gpt-5' });

    expect(cost.input).toBeCloseTo(1.25, 5);
    expect(cost.output).toBeCloseTo(10.0, 5);
    expect(round(cost.total)).toBe(11.25);
  });

  it('gpt-5-mini: resolves and totals $2.25 for 1M in + 1M out', () => {
    const cost = computeCost({ usage: oneMillionEach, provider: 'openai', model: 'gpt-5-mini' });

    expect(cost.input).toBeCloseTo(0.25, 5);
    expect(cost.output).toBeCloseTo(2.0, 5);
    expect(round(cost.total)).toBe(2.25);
  });

  it('gpt-5-nano: resolves and totals $0.45 for 1M in + 1M out', () => {
    const cost = computeCost({ usage: oneMillionEach, provider: 'openai', model: 'gpt-5-nano' });

    expect(cost.input).toBeCloseTo(0.05, 5);
    expect(cost.output).toBeCloseTo(0.4, 5);
    expect(round(cost.total)).toBe(0.45);
  });

  it('gpt-5-pro: resolves and totals $135.00 for 1M in + 1M out', () => {
    const cost = computeCost({ usage: oneMillionEach, provider: 'openai', model: 'gpt-5-pro' });

    expect(cost.input).toBeCloseTo(15.0, 5);
    expect(cost.output).toBeCloseTo(120.0, 5);
    expect(round(cost.total)).toBe(135.0);
  });

  it('gpt-6-astra: resolves at standard rate under the 272K long-context threshold', () => {
    const usage = basicUsage(200_000, 100_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-6-astra' });

    // Input: 0.2M × $10.00 = $2.00, Output: 0.1M × $50.00 = $5.00
    expect(cost.input).toBeCloseTo(2.0, 5);
    expect(cost.output).toBeCloseTo(5.0, 5);
    expect(cost.isPartial).toBe(true); // hasInvisibleReasoningTokens
  });

  it('gpt-6-astra: long context (>272K input) bills the FULL request at 2x input / 1.5x output', () => {
    const usage = basicUsage(300_000, 100_000);
    const cost = computeCost({ usage, provider: 'openai', model: 'gpt-6-astra' });

    // Long-context: Input $20.00/1M, Output $75.00/1M applied to the whole request
    // 0.3M × $20.00 = $6.00, 0.1M × $75.00 = $7.50
    expect(cost.input).toBeCloseTo(6.0, 5);
    expect(cost.output).toBeCloseTo(7.5, 5);
    expect(round(cost.total)).toBe(13.5);
    expect(cost.isPartial).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2026-10-04 models/pricing refresh: new rows, OpenAI >272K long-context, DeepSeek alias
// ---------------------------------------------------------------------------

describe('computeCost — 2026-10-04 refresh: new model rows (one golden per provider)', () => {
  const oneMillionEach = basicUsage(1_000_000, 1_000_000);
  const hundredKEach = basicUsage(100_000, 100_000);

  it('claude-opus-5-5: $4 in / $20 out, cache read 0.05x ($0.20)', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-opus-5-5',
    });
    expect(cost.input).toBeCloseTo(4.0, 5);
    expect(cost.output).toBeCloseTo(20.0, 5);
    expect(round(cost.total)).toBe(24.0);
    expect(cost.isPartial).toBe(false);

    const cached = computeCost({
      usage: basicUsage(0, 0, { cacheReadTokens: 1_000_000, cacheCreationTokens: 1_000_000 }),
      provider: 'anthropic',
      model: 'claude-opus-5-5',
    });
    expect(cached.cacheRead).toBeCloseTo(0.2, 5); // 0.05x base input, documented rate
    expect(cached.cacheWrite).toBeCloseTo(5.0, 5);
  });

  it('claude-sonnet-5-5: $2 in / $10 out', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
    });
    expect(cost.input).toBeCloseTo(2.0, 5);
    expect(cost.output).toBeCloseTo(10.0, 5);
    expect(round(cost.total)).toBe(12.0);
    expect(cost.isPartial).toBe(false);
  });

  it('claude-haiku-5-5: $0.10 in / $0.50 out, cache rates, not partial (short tier)', () => {
    // 30K each => 90K total prompt tokens, below the 100K long-context threshold.
    const cost = computeCost({
      usage: basicUsage(30_000, 30_000, {
        cacheReadTokens: 30_000,
        cacheCreationTokens: 30_000,
      }),
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
    });
    expect(cost.input).toBeCloseTo(0.003, 8);
    expect(cost.output).toBeCloseTo(0.015, 8);
    expect(cost.cacheRead).toBeCloseTo(0.0003, 8);
    expect(cost.cacheWrite).toBeCloseTo(0.00375, 8);
    expect(cost.isPartial).toBe(false);
  });

  describe('claude-haiku-5-5 long-context tier (100K prompt tokens, cache read/write count)', () => {
    const run = (inputTokens: number, outputTokens: number, o: Partial<LlmUsage> = {}) =>
      computeCost({
        usage: basicUsage(inputTokens, outputTokens, o),
        provider: 'anthropic',
        model: 'claude-haiku-5-5',
      });

    it('exactly 100,000 prompt tokens prices at the short tier', () => {
      const cost = run(100_000, 20_000);
      expect(cost.input).toBeCloseTo(0.01, 8);
      expect(cost.output).toBeCloseTo(0.01, 8);
      expect(cost.total).toBeCloseTo(0.02, 8);
    });

    it('100,001 prompt tokens prices at the long tier', () => {
      const cost = run(100_001, 20_000);
      expect(cost.input).toBeCloseTo(0.0500005, 8);
      expect(cost.output).toBeCloseTo(0.05, 8);
      expect(cost.total).toBeCloseTo(0.1000005, 8);
    });

    it('cache read + write push total over 100K: all four components use long-tier rates', () => {
      // 1,000 input + 60,000 cache read + 40,001 cache write = 101,001 prompt tokens.
      const cost = run(1_000, 2_000, { cacheReadTokens: 60_000, cacheCreationTokens: 40_001 });
      expect(cost.input).toBeCloseTo(0.0005, 8);
      expect(cost.output).toBeCloseTo(0.005, 8);
      expect(cost.cacheRead).toBeCloseTo(0.003, 8);
      expect(cost.cacheWrite).toBeCloseTo(0.025000625, 8);
      expect(cost.total).toBeCloseTo(0.033500625, 8);
    });

    it('same small request below the threshold uses short-tier cache write rate', () => {
      const cost = run(1_000, 2_000, { cacheReadTokens: 60_000, cacheCreationTokens: 39_000 });
      expect(cost.cacheWrite).toBeCloseTo(0.004875, 8);
    });
  });

  it('cache write falls back to cacheWritePer1M in the long tier when longContextCacheWritePer1M is undefined', () => {
    const cost = computeCost({
      usage: basicUsage(1_000, 0, { cacheCreationTokens: 1_000_000 }),
      provider: 'anthropic',
      model: 'm',
      pricingTable: {
        ...DEFAULT_PRICING_TABLE,
        anthropic: {
          m: {
            inputPer1M: 1,
            outputPer1M: 1,
            cacheWritePer1M: 2,
            longContextThreshold: 500,
            longContextInputPer1M: 5,
            verifiedAt: '2026-10-23',
            sourceUrl: 'https://example.com',
          },
        },
      },
    });
    expect(cost.cacheWrite).toBeCloseTo(2, 8);
    expect(cost.input).toBeCloseTo(0.005, 8);
  });

  it('gpt-6-sol: $2 in / $10 out at 100K each, isPartial (invisible reasoning)', () => {
    const cost = computeCost({ usage: hundredKEach, provider: 'openai', model: 'gpt-6-sol' });
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(1.0, 5);
    expect(cost.isPartial).toBe(true);
  });

  it('gpt-6.1-sol: $2 in / $10 out, cache read $0.10', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 100_000, { cacheReadTokens: 100_000 }),
      provider: 'openai',
      model: 'gpt-6.1-sol',
    });
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(1.0, 5);
    expect(cost.cacheRead).toBeCloseTo(0.01, 5);
  });

  it('gpt-6-luna: $0.10 in / $0.50 out at 100K each', () => {
    const cost = computeCost({ usage: hundredKEach, provider: 'openai', model: 'gpt-6-luna' });
    expect(cost.input).toBeCloseTo(0.01, 6);
    expect(cost.output).toBeCloseTo(0.05, 6);
    expect(cost.isPartial).toBe(true);
  });

  it('gpt-6-sol and gpt-6-luna cache-write rates ($2.50 / $0.125) are billed', () => {
    expect(DEFAULT_PRICING_TABLE.openai['gpt-6-sol']?.cacheWritePer1M).toBe(2.5);
    expect(DEFAULT_PRICING_TABLE.openai['gpt-6-luna']?.cacheWritePer1M).toBe(0.125);
    const usage = basicUsage(0, 0, { cacheCreationTokens: 100_000 });
    const sol = computeCost({ usage, provider: 'openai', model: 'gpt-6-sol' });
    const luna = computeCost({ usage, provider: 'openai', model: 'gpt-6-luna' });
    expect(sol.cacheWrite).toBeCloseTo(0.25, 6); // 0.1M × $2.50
    expect(luna.cacheWrite).toBeCloseTo(0.0125, 6); // 0.1M × $0.125
  });

  it('deepseek-flash: $0.15 in / $0.60 out', () => {
    const cost = computeCost({
      usage: oneMillionEach,
      provider: 'deepseek',
      model: 'deepseek-flash',
    });
    expect(cost.input).toBeCloseTo(0.15, 5);
    expect(cost.output).toBeCloseTo(0.6, 5);
    expect(cost.isPartial).toBe(false);
  });
});

describe('computeCost — OpenAI >272K long-context surcharge (2026-10-04)', () => {
  it('gpt-6-sol: at exactly 272K prompt tokens stays on standard rates', () => {
    const cost = computeCost({
      usage: basicUsage(272_000, 100_000),
      provider: 'openai',
      model: 'gpt-6-sol',
    });
    expect(cost.input).toBeCloseTo(0.544, 5); // 0.272M × $2.00
    expect(cost.output).toBeCloseTo(1.0, 5); // 0.1M × $10.00
  });

  it('gpt-6-sol: above 272K the FULL request bills at 2x input and 1.5x output', () => {
    const cost = computeCost({
      usage: basicUsage(300_000, 100_000),
      provider: 'openai',
      model: 'gpt-6-sol',
    });
    expect(cost.input).toBeCloseTo(1.2, 5); // 0.3M × $4.00 (not just the excess)
    expect(cost.output).toBeCloseTo(1.5, 5); // 0.1M × $15.00
  });

  it('gpt-6-sol: cache read tokens count toward the threshold and bill at the long-context cache rate', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 0, { cacheReadTokens: 200_000 }),
      provider: 'openai',
      model: 'gpt-6-sol',
    });
    // 300K total prompt tokens > 272K → input $4.00, cache read $0.40
    expect(cost.input).toBeCloseTo(0.4, 5);
    expect(cost.cacheRead).toBeCloseTo(0.08, 5);
  });

  it.each([
    ['gpt-6.1-sol', 4.0, 15.0],
    ['gpt-6-luna', 0.2, 0.75],
    ['gpt-5.6-sol', 10.0, 45.0],
    ['gpt-5.6-terra', 4.0, 18.0],
    ['gpt-5.6-luna', 0.4, 1.8],
    ['gpt-5.5', 10.0, 45.0],
    ['gpt-5.4', 5.0, 22.5],
    ['gpt-5.4-pro', 60.0, 270.0],
  ])('%s: 1M in + 1M out bills at long-context rates %d / %d', (model, inRate, outRate) => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000),
      provider: 'openai',
      model,
    });
    expect(cost.input).toBeCloseTo(inRate, 5);
    expect(cost.output).toBeCloseTo(outRate, 5);
  });
});

// ---------------------------------------------------------------------------
// 2026-11-02 refresh: sonnet-5-5 cache read, gemini-4-argon, gpt-6.1-terra
// ---------------------------------------------------------------------------

describe('computeCost — 2026-11-02 refresh', () => {
  it('claude-sonnet-5-5: cache read bills at $0.10/MTok (0.05x, not the 0.1x default)', () => {
    const cost = computeCost({
      usage: basicUsage(0, 0, { cacheReadTokens: 1_000_000 }),
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
    });
    expect(cost.cacheRead).toBeCloseTo(0.1, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-4-argon: standard $4 / $20 / $0.20 since 2026-12-01 (no long-context tier)', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000, { cacheReadTokens: 1_000_000 }),
      provider: 'gemini',
      model: 'gemini-4-argon',
    });
    expect(cost.input).toBeCloseTo(4.0, 5);
    expect(cost.output).toBeCloseTo(20.0, 5);
    expect(cost.cacheRead).toBeCloseTo(0.2, 5);
    expect(cost.isPartial).toBe(false);
    expect(DEFAULT_PRICING_TABLE.gemini['gemini-4-argon']?.notes).toContain('2026-12-01');
  });

  it('gpt-6.1-terra: standard rates at exactly 272K prompt tokens', () => {
    const cost = computeCost({
      usage: basicUsage(272_000, 100_000),
      provider: 'openai',
      model: 'gpt-6.1-terra',
    });
    expect(cost.input).toBeCloseTo(0.272, 5); // 0.272M × $1.00
    expect(cost.output).toBeCloseTo(0.5, 5); // 0.1M × $5.00
  });

  it('gpt-6.1-terra: above 272K the FULL request bills at 2x input, 1.5x output, 2x cache read', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 100_000, { cacheReadTokens: 200_000 }),
      provider: 'openai',
      model: 'gpt-6.1-terra',
    });
    // 300K total prompt tokens > 272K → input $2.00, output $7.50, cache read $0.10
    expect(cost.input).toBeCloseTo(0.2, 5);
    expect(cost.output).toBeCloseTo(0.75, 5);
    expect(cost.cacheRead).toBeCloseTo(0.02, 5);
  });

  it('gpt-6-terra is intentionally absent (no published price)', () => {
    expect(DEFAULT_PRICING_TABLE.openai['gpt-6-terra']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 2026-11-14 refresh: new models, sonar / gemini-3.5-flash repricing, gpt-5.5-pro tier
// ---------------------------------------------------------------------------

describe('computeCost — 2026-11-14 refresh', () => {
  it('claude-fable-5-2: $8 in / $40 out / $0.20 cache read per 1M', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000, { cacheReadTokens: 1_000_000 }),
      provider: 'anthropic',
      model: 'claude-fable-5-2',
    });
    expect(cost.input).toBeCloseTo(8.0, 5);
    expect(cost.output).toBeCloseTo(40.0, 5);
    expect(cost.cacheRead).toBeCloseTo(0.2, 5);
    expect(cost.isPartial).toBe(false);
  });

  it('gemini-4-carbon: standard $4 / $20 / $0.20 since the 2026-12-01 step-up', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000, { cacheReadTokens: 1_000_000 }),
      provider: 'gemini',
      model: 'gemini-4-carbon',
    });
    expect(cost.input).toBeCloseTo(4.0, 5);
    expect(cost.output).toBeCloseTo(20.0, 5);
    expect(cost.cacheRead).toBeCloseTo(0.2, 5);
    expect(DEFAULT_PRICING_TABLE.gemini['gemini-4-carbon']?.notes).toContain('2026-12-01');
  });

  it('gemini-4-hydrogen: $1.50 in / $7.50 out / $0.075 cache read per 1M', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000, { cacheReadTokens: 1_000_000 }),
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
    });
    expect(cost.input).toBeCloseTo(1.5, 5);
    expect(cost.output).toBeCloseTo(7.5, 5);
    expect(cost.cacheRead).toBeCloseTo(0.075, 5);
  });

  it('perplexity sonar: Agent API rate $0.25 in / $2.50 out, still partial (tool fees not modeled)', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000),
      provider: 'perplexity',
      model: 'sonar',
    });
    expect(cost.input).toBeCloseTo(0.25, 5);
    expect(cost.output).toBeCloseTo(2.5, 5);
    expect(cost.total).toBeCloseTo(2.75, 5);
    expect(cost.isPartial).toBe(true);
  });

  it('gemini-3.5-flash: priced at the routed gemini-3.6-flash rate ($0.75 / $3.75 / $0.075)', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000, { cacheReadTokens: 1_000_000 }),
      provider: 'gemini',
      model: 'gemini-3.5-flash',
    });
    expect(cost.input).toBeCloseTo(0.75, 5);
    expect(cost.output).toBeCloseTo(3.75, 5);
    expect(cost.cacheRead).toBeCloseTo(0.075, 5);
  });

  it('gpt-5.5-pro: above 272K input the long-context tier bills the FULL request at $60 / $270', () => {
    const cost = computeCost({
      usage: basicUsage(300_000, 100_000),
      provider: 'openai',
      model: 'gpt-5.5-pro',
    });
    expect(cost.input).toBeCloseTo(18.0, 5); // 0.3M x $60
    expect(cost.output).toBeCloseTo(27.0, 5); // 0.1M x $270
  });
});

// ---------------------------------------------------------------------------
// 2026-11-19 refresh: OpenAI GPT-6.2 rows (astra, sol) + specialist models
// ---------------------------------------------------------------------------

describe('computeCost — 2026-11-19 refresh (OpenAI GPT-6.2)', () => {
  it('gpt-6.2-astra short context: $8 in / $40 out / $0.40 cache read', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 50_000, { cacheReadTokens: 100_000 }),
      provider: 'openai',
      model: 'gpt-6.2-astra',
    });
    // 200K prompt tokens <= 272K → standard rates
    expect(cost.input).toBeCloseTo(0.8, 5); // 0.1M × $8.00
    expect(cost.output).toBeCloseTo(2.0, 5); // 0.05M × $40.00
    expect(cost.cacheRead).toBeCloseTo(0.04, 5); // 0.1M × $0.40
    expect(cost.isPartial).toBe(true); // invisible reasoning tokens
  });

  it('gpt-6.2-astra long context: >272K bills the FULL request at $16 in / $60 out', () => {
    const cost = computeCost({
      usage: basicUsage(300_000, 100_000),
      provider: 'openai',
      model: 'gpt-6.2-astra',
    });
    expect(cost.input).toBeCloseTo(4.8, 5); // 0.3M × $16.00
    expect(cost.output).toBeCloseTo(6.0, 5); // 0.1M × $60.00
  });

  it('gpt-6.2-sol short context: $2 in / $10 out / $0.10 cache read', () => {
    const cost = computeCost({
      usage: basicUsage(100_000, 50_000, { cacheReadTokens: 100_000 }),
      provider: 'openai',
      model: 'gpt-6.2-sol',
    });
    expect(cost.input).toBeCloseTo(0.2, 5); // 0.1M × $2.00
    expect(cost.output).toBeCloseTo(0.5, 5); // 0.05M × $10.00
    expect(cost.cacheRead).toBeCloseTo(0.01, 5); // 0.1M × $0.10
    expect(cost.isPartial).toBe(true);
  });

  it('gpt-6.2-sol long context: >272K bills the FULL request at $4 in / $15 out', () => {
    const cost = computeCost({
      usage: basicUsage(300_000, 100_000),
      provider: 'openai',
      model: 'gpt-6.2-sol',
    });
    expect(cost.input).toBeCloseTo(1.2, 5); // 0.3M × $4.00
    expect(cost.output).toBeCloseTo(1.5, 5); // 0.1M × $15.00
  });

  it('cache-write rates are carried for the 30-minute tier', () => {
    expect(DEFAULT_PRICING_TABLE.openai['gpt-6.2-astra']?.cacheWritePer1M).toBe(10);
    expect(DEFAULT_PRICING_TABLE.openai['gpt-6.2-sol']?.cacheWritePer1M).toBe(2.5);
  });

  it.each([
    ['gpt-6.2-astra-law', 8, 40],
    ['gpt-6-cyber', 20, 100],
    ['gpt-6-rosalind', 10, 50],
  ])('%s resolves at $%d in / $%d out per 1M (specialist row)', (model, inRate, outRate) => {
    // 100K prompt tokens <= 272K → standard rates
    const short = computeCost({ usage: basicUsage(100_000, 100_000), provider: 'openai', model });
    expect(short.input).toBeCloseTo(0.1 * inRate, 5);
    expect(short.output).toBeCloseTo(0.1 * outRate, 5);
  });

  it('gpt-5.6-sol is at its standard rate after the promo and notes the 2026-11-30 end', () => {
    expect(DEFAULT_PRICING_TABLE.openai['gpt-5.6-sol']?.inputPer1M).toBe(5);
    expect(DEFAULT_PRICING_TABLE.openai['gpt-5.6-sol']?.notes).toContain('2026-11-30');
  });
});

// ---------------------------------------------------------------------------
// 2026-12-14 sync to the price book ledger: new rows and the o1-mini correction
// ---------------------------------------------------------------------------

describe('computeCost — 2026-12-14 price book sync', () => {
  it.each([
    ['openai', 'gpt-6.3-astra', 8, 40],
    ['openai', 'gpt-5.6-cyber', 12.5, 75],
    ['openai', 'gpt-5.5-cyber-preview', 12.5, 75],
    ['openai', 'gpt-rosalind-research', 5, 25],
    ['openai', 'gpt-rosalind-discovery', 5, 25],
    ['openai', 'gpt-6-astra-law', 10, 50],
    ['openai', 'o1-mini', 1.1, 4.4],
    ['gemini', 'gemini-4-neon', 3, 15],
  ] as const)('%s %s resolves at $%d in / $%d out per 1M', (provider, model, inRate, outRate) => {
    // 100K prompt tokens stays under every long-context threshold → standard rates
    const cost = computeCost({ usage: basicUsage(100_000, 100_000), provider, model });
    expect(cost.input).toBeCloseTo(0.1 * inRate, 5);
    expect(cost.output).toBeCloseTo(0.1 * outRate, 5);
  });

  it('gpt-6.3-astra: 1M in + 1M out bills at long-context rates 16 / 60', () => {
    const cost = computeCost({
      usage: basicUsage(1_000_000, 1_000_000),
      provider: 'openai',
      model: 'gpt-6.3-astra',
    });
    expect(cost.input).toBeCloseTo(16, 5);
    expect(cost.output).toBeCloseTo(60, 5);
  });
});
