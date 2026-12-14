# @diabolicallabs/llm-pricing

## 1.15.0

### Minor Changes

- d3551b3: Sync the pricing table to the price book ledger as of 2026-12-14.
  
  - Price changes: `gpt-5.6-sol` is 5/30 from 2026-12-01 (promotional 4/20 ended; cache read 0.50, cache write 6.25, long context 10/45/1.00); `gemini-4-carbon` and `gemini-4-argon` are 4/20 (cache read 0.20) from 2026-12-01 (introductory 2/10 ended); `o1-mini` corrected to 1.10/4.40.
  - `gemini-2.5-pro` and `gemini-2.5-flash` shut down 2026-12-01 and now bill as `gemini-3.8-flash` and `gemini-3.5-flash-lite` (`deprecatedAliasFor` set; `gemini-2.5-pro` rates changed to match). Calls to either id now log the one-time `pricing_deprecated_alias` warning.
  - New models: `gpt-6.3-astra`, `gpt-5.6-cyber`, `gpt-5.5-cyber-preview`, `gpt-rosalind-research`, `gpt-rosalind-discovery`, `gpt-6-astra-law`, `gemini-4-neon`.
  - `grok-build-0.1` is retired (row kept for back-compat).
  - Notes, source URLs and `verifiedAt` refreshed on 77 other rows; no other rate changed.
  
  The table has no effective dating, so usage from before 2026-12-01 that is costed with this version uses the new rates: `gpt-5.6-sol` and Gemini 4 costs come out higher than what was billed, `gemini-2.5-pro` lower. Re-cost historical usage with the version that was current at the time.

## 1.14.0

### Minor Changes

- 1f02a9c: Add OpenAI GPT-6.2 rows (`gpt-6.2-astra`, `gpt-6.2-sol`) and the specialist models `gpt-6.2-astra-law`, `gpt-6-cyber` and `gpt-6-rosalind`, all read from OpenAI's pricing and model pages on 2026-11-19. Re-confirm the GPT-6.x and `gpt-5.6-sol` rates and deprecation status, and record that the `gpt-5.6-sol` promotional price ends 2026-11-30 with no published follow-on rate (not applied).

## 1.13.0

### Minor Changes

- 36a5412: Pricing table refresh verified 2026-11-14. Adds `claude-fable-5-2`, `claude-mythos-5-2` (limited availability), `claude-opus-4-5-20251101`, `gemini-4-carbon` (introductory $2 / $10 / $0.10; steps up to $4 / $20 / $0.20 on 2026-12-01), `gemini-4-hydrogen`, and `gemini-3.1-pro-preview-customtools`.
  
  Computed costs change for existing models, which callers on caret ranges will see:
  
  - `perplexity` `sonar` is repriced from $1.00 / $1.00 to the Agent API rate of $0.25 input / $2.50 output / $0.0625 cache read (the only Sonar rate Perplexity publishes). Input cost falls 75% but output cost rises 2.5x, so computed cost rises whenever output tokens exceed half of input tokens (example: 500K input / 300K output goes from $0.80 to $0.875). Still `isPartial` because tool fees are not modeled. `sonar-pro`, `sonar-reasoning-pro` and `sonar-deep-research` keep their rates, now flagged as unverified since 2026-07-25.
  - `gemini-3.5-flash` is repriced from $1.50 / $9.00 / $0.15 to $0.75 / $3.75 / $0.075, the rate of `gemini-3.6-flash`, which the ID now routes to. Computed cost falls by about half. Google does not state the billing rate for routed calls, so this is unverified.
  - `gpt-5.5-pro` gains a long-context tier: prompts above 272K input tokens bill the full request at $60 input / $270 output, so computed cost rises for requests above 272K input tokens (previously billed at $30 / $180 with no tier). The tier comes from the OpenAI pricing page, is not stated on the model page, and is unconfirmed.
  
  Corrects notes for `gemini-2.5-pro` and `gemini-2.5-flash` (shutdown 2026-12-01), `gpt-5.6-sol` (promotional pricing ends 2026-11-30), the `gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `gpt-5-pro`, `o3` and `o3-pro` replacement models, and `claude-haiku-4-5`.

## 1.12.0

### Minor Changes

- 2b3d1b0: Pricing table refresh verified 2026-11-02. Fixes `claude-sonnet-5-5` cache read ($0.20 -> $0.10). Adds `gemini-4-argon` (introductory $2 / $10 / $0.10; steps up to $4 / $20 / $0.20 on 2026-12-01), `gpt-6.1-terra`, `gemini-robotics-er-2-preview`, `chat-latest`, `gpt-5-search-api`, and retired history rows `claude-opus-4-1`, `claude-opus-4`, `claude-sonnet-4`. Updates OpenAI deprecation notes (gpt-4.1/4.1-mini/4o/4o-mini shutdown 2027-01-14; gpt-4.1-nano, o1, o3-mini, o4-mini already shut down 2026-10-23).

## 1.11.0

### Minor Changes

- 375515b: Add long-context cache-write tier support. `ModelPricing` gains optional `longContextCacheWritePer1M` (5-minute write) and `longContextCacheWrite1hPer1M` (data only); `computeCost()` uses the former for cache-creation tokens when total prompt tokens exceed `longContextThreshold`, falling back to `cacheWritePer1M` when undefined. `claude-haiku-5-5` now prices correctly on both sides of its 100K-token threshold (input, output, cache read, cache write). No existing model's computed cost changes.

## 1.10.0

### Minor Changes

- 136601a: Raise `engines.node` to `>=22.12.0`; Node 20 (end of life April 2026) is no longer supported.

## 1.9.0

### Minor Changes

- e3bc6e9: feat: pricing table triage refresh (2026-10-05). Adds `gpt-4.1-mini` ($0.40 / $1.60) and `gpt-4.1-nano` ($0.10 / $0.40, shuts down 2026-10-23) rows, refreshes `verifiedAt`/`sourceUrl` to official provider pages, and updates deprecation notes (`o3`, `o4-mini`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gpt-6-sol`, `gpt-5.6-sol`, Perplexity Sonar). No existing price changed and no model keys were removed.

## 1.8.1

### Patch Changes

- caf4856: Perplexity `sonar`, `sonar-pro`, and `sonar-reasoning-pro` now set `partialCostCoverage: true`, so `computeCost()` returns `cost.isPartial: true` for them. Per-request fees ($5-14 per 1K requests, by context size) are not modeled, so the token-cost total was always a floor; the flag now says so. Token rates and `cost.total` are unchanged. `sonar-deep-research` already carried the flag.

## 1.8.0

### Minor Changes

- 98378de: feat: models and pricing refresh (2026-10-04).
  
  New rows: `claude-opus-5-5` ($4 / $20, cache read $0.20), `claude-sonnet-5-5` ($2 / $10), `gpt-6-sol` ($2 / $10), `gpt-6.1-sol` ($2 / $10, cache read $0.10, cache write $2.50), `gpt-6-luna` ($0.10 / $0.50), `deepseek-flash` ($0.15 / $0.60 / cache $0.003). Cache-write rates per OpenAI's pricing page: `gpt-6-sol` $2.50, `gpt-6.1-sol` $2.50, `gpt-6-luna` $0.125 (the 2x long-context cache-write rate is not modeled, as for `gpt-6-astra`).
  
  **Behavior change: OpenAI long-context pricing now applies.** `gpt-6-sol`, `gpt-6.1-sol`, `gpt-6-luna`, `gpt-5.6-sol/terra/luna`, `gpt-5.5`, `gpt-5.4` and `gpt-5.4-pro` now carry `longContext*` fields (threshold 272,000 prompt tokens: 2x input/cache, 1.5x output on the FULL request). `computeCost()` for any call on these models whose prompt (input + cache read + cache write tokens) exceeds 272K will now report a higher cost than before. The 5.6 trio also gains `cacheWritePer1M` (1.25x input).
  
  **DeepSeek flash rates changed.** `deepseek-v4-flash` (legacy name, now served by `deepseek-flash`) re-rated from $0.22 / $0.66 / $0.007 to $0.15 / $0.60 / $0.003 and marked `deprecatedAliasFor: 'deepseek-flash'` (so `computeCost()` now emits the `pricing_deprecated_alias` warning for it). `deepseek-chat` / `deepseek-reasoner` alias target re-pointed to `deepseek-flash`; their stored historical rates are unchanged.
  
  Other: `gpt-5.2-pro` `cacheReadPer1M` removed (OpenAI publishes no cached-input price for pro models; cached tokens on it now cost 0 instead of an aggregator guess). Corrected the wrong `gpt-4.1` "shutdown 2026-10-23" note (only `gpt-4.1-nano` shuts down that day). Added deprecation/retirement notes for Anthropic, OpenAI, Gemini and Perplexity rows. No model keys were removed and no existing price changed other than the DeepSeek flash row.

## 1.7.0

### Minor Changes

- 2464673: Add server tool fee pricing and the full current Grok model table.
  
  - `ModelPricing.serverToolFees` (USD per unit) and exported `ServerToolUsageKey`.
  - `computeCost` accepts optional `usage.serverToolUsage`, returns an optional `LlmCost.serverTools` component included in `total`, and sets `isPartial: true` when a non-zero count has no fee entry.
  - xAI table now covers grok-4.7, grok-4.6, grok-4.5, grok-4.3, grok-4.20-0309-reasoning, grok-4.20-0309-non-reasoning, grok-4.20-multi-agent-0309 and grok-build-0.1, each with web search, X post, X profile, code interpreter, file search, MCP and image generation ($0.05 per image, derived from a live call) tool fees.
  - Behavior change: the long-context threshold now compares total prompt tokens (`inputTokens + cacheReadTokens + cacheCreationTokens`) instead of `inputTokens` alone. A large prompt that is mostly cached now correctly takes the long-context tier for any provider that reports cache tokens separately.

## 1.6.0

### Minor Changes

- 48a8b93: feat(pricing): add claude-fable-5-1, claude-mythos-5-1, gpt-6-astra, gpt-5/mini/nano/pro rows; fix gpt-5.6-sol drift

  **New rows:**

  - `claude-fable-5-1` / `claude-mythos-5-1`: $10/$50 per 1M input/output, same tier as
    `claude-fable-5`/`claude-mythos-5`. Cache reads are priced at **0.25/1M — a 0.025x
    multiplier on base input**, not the standard 0.1x every other Claude model in this
    table uses. This is Anthropic's own documented rate (pricing page footnote), not an
    error — do not "correct" it toward `inputPer1M * 0.1`.
  - `gpt-6-astra`: $10/$50/$1.00 standard tier, reasoning model (invisible reasoning
    tokens like the rest of the o-series/gpt-5.6 family). Carries a long-context billing
    tier: prompts over 272K input tokens bill the **entire request** at 2x input/cache
    and 1.5x output rates (`longContextThreshold`/`longContextInputPer1M`/
    `longContextOutputPer1M`/`longContextCacheReadPer1M`).
  - `gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `gpt-5-pro`: coverage gap fill — these were live
    on OpenAI's pricing page but absent from the table entirely.

  **Correction — `gpt-5.6-sol` was mispriced by up to 33%.** The table had $5.00/$30.00/
  $0.50 (sourced from a secondary aggregator, `verifiedAt: 2026-07-25`). Live
  `developers.openai.com/api/docs/pricing` confirms **$4.00/$20.00/$0.40** — independently
  corroborated by `gpt-6-astra` pricing being exactly 2.5x this corrected rate.
  **Downstream consumers on caret ranges (GEOAudit is a confirmed live consumer) will see
  reported Sol output costs drop ~33% on upgrade. This is a correction of a pre-existing
  overcharge in cost reporting, not a regression — do not revert.**

  **Notes-only (no price change):** `gemini-3.6-flash`/`3.7-flash`/`3.8-flash` now carry a
  `notes` field flagging that current pricing is introductory through 2026-12-31, doubling
  to $1.50/$7.50 (cacheRead $0.15) from 2027-01-01 — so the January jump isn't mis-flagged
  as drift by the monthly n8n check.

  All figures live-verified against vendor primary sources on 2026-09-05 (see
  `proj-plan/dlabs-toolkit/research/mano-pricing-audit-2026-09-05.md`).

## 1.5.0

### Minor Changes

- 83d1398: feat(gemini): add gemini-3.8-flash pricing row

  `gemini-3.8-flash` (GA 2026-09-02) is now priced in `DEFAULT_PRICING_TABLE` at the same
  rate as `gemini-3.7-flash`: $0.75 / $3.75 / $0.075 per 1M input/output/cache-read tokens.

  **Promotional pricing ends 2027-01-01** for both `gemini-3.7-flash` and
  `gemini-3.8-flash` — Google's list price rises to $1.50 / $7.50 / $0.15 per 1M tokens
  from that date. Expect the January drift check to flag this as a pricing change on both
  models when it fires.

## 1.4.3

### Patch Changes

- a0684bf: fix(gemini): remove phantom gemini-3.1-pro pricing entry

  `pricing/table.json` carried a pricing row for the bare, non-preview `gemini-3.1-pro`
  model ID. A 2026-08-18 pricing-drift audit flagged it as a possible phantom entry;
  that has now been verified directly against `ai.google.dev/gemini-api/docs/models` —
  only `gemini-3.1-pro-preview` exists. Google never shipped a GA, non-preview
  `gemini-3.1-pro`.

  The entry is removed from `pricing/table.json` and `packages/llm-pricing/src/table.ts`
  (regenerated via `node pricing/sync-bundled.mjs`, not hand-edited).
  `computeCost({ provider: 'gemini', model: 'gemini-3.1-pro' })` now behaves like any
  other unknown model: zero cost, `isPartial: true`, `pricing_unknown_model` warning
  emitted.

  **Patch:** removes a data entry for a model that was never real — no consumer could
  have been correctly relying on pricing data for a nonexistent model ID. Callers
  should use `gemini-3.1-pro-preview` (real, unaffected) instead.

## 1.4.2

### Patch Changes

- 5c4248f: Pricing drift correction sweep (Anthropic, OpenAI, DeepSeek, xAI) — 2026-08-18

  - `claude-sonnet-5`: Anthropic cancelled the planned 2026-08-31 increase to $3/$15 — the
    $2/$10 rate is now permanent standard pricing. Updated input/output/cache rates accordingly.
  - `claude-haiku-3`, `claude-haiku-3-5`: added retirement notes (first-party API retired
    2026-04-20 and 2026-02-19 respectively; `claude-haiku-3-5` remains live on Bedrock/GCP).
    No price change — retained for historical cost calculations.
  - `gpt-5.6-terra`: corrected — table was 25% overpriced ($2.5/$15 → $2.0/$12).
  - `gpt-5.6-luna`: corrected — table was 5x overpriced ($1.0/$6.0 → $0.20/$1.20).
  - `gpt-4.1`, `o1`, `o3`, `o3-mini`, `o4-mini`: added scheduled-shutdown notes
    (2026-10-23, except `o3` at 2026-12-11) per OpenAI's deprecations page.
  - `deepseek-chat`, `deepseek-reasoner`: notes updated — fully retired 2026-07-24, no longer
    a live alias despite the `deprecatedAliasFor` field; API calls now error.
  - `deepseek-v4-flash`, `deepseek-v4-pro`: repriced to the new off-peak baseline rate
    following DeepSeek's introduction of peak/off-peak differential pricing (peak windows
    01:00-04:00 and 06:00-10:00 UTC, ~2x off-peak). Added notes warning `computeCost()`
    does not model time-of-day pricing.
  - Added `grok-4.6` (xAI's new flagship, launched 2026-08-12). Same headline input/output
    rate as `grok-4.5` ($2.0/$6.0) but cached-input pricing is ~67% higher ($0.50 vs $0.30
    base tier, $1.00 vs $0.60 long-context). Verified directly against
    https://docs.x.ai/developers/models/grok-4.6.

  All changes verified against live provider docs 2026-08-18 (4-agent research sweep,
  Owner-approved scope). `pricing:verify` is clean except for the expected `deepseek-v4-flash`/
  `deepseek-v4-pro` peak/off-peak gap (Owner-approved: table holds off-peak baseline, matching
  the existing convention for Gemini's future-dated rate hikes).

## 1.4.1

### Patch Changes

- 062e46f: Add `gemini-3.7-flash` pricing, reprice `gemini-3.6-flash` to match introductory rate

  Google shipped `gemini-3.7-flash` (stable GA) on 2026-08-13 and repriced `gemini-3.6-flash`
  down to match its introductory rate ($0.75/$3.75/$0.075 per 1M input/output/cache-read tokens,
  in effect through 2026-12-31). Verified against https://ai.google.dev/gemini-api/docs/pricing.

## 1.4.0

### Minor Changes

- a1da2a9: Add `xai` as a first-class provider. `Provider` union now includes `'xai'`, `PricingTable` gains an `xai: Record<string, ModelPricing>` key, and the bundled table ships one model: `grok-4.5` ($2/$6 per 1M input/output, sub-200K tier; $4/$12 long-context tier above 200K input tokens, same threshold shape as `gemini-3.1-pro`). Verified live against `docs.x.ai/developers/models/grok-4.5` 2026-07-25.

  Updated every site in the package that enumerates all providers to include `xai`: `PricingTable`/`Provider` in `types.ts`, `REQUIRED_PROVIDERS` in `fetch-remote.ts` (remote-table schema validation), and the canonical `pricing/table.json` + `pricing/table.schema.json` + `pricing/sync-bundled.mjs` codegen pipeline that regenerates `src/table.ts`.

  This is additive only — no existing provider's shape or any exported function signature changed. **Downstream flag:** any consumer doing an exhaustive `switch`/if-chain over `Provider` without a `default` case will now fail to typecheck until it adds an `'xai'` arm. This is intentional — TypeScript should catch the gap at compile time, not at runtime. No currently known downstream consumer (GEOAudit, FitCheckerApp, labs) does this today per a repo grep at the time of writing, but caret-range consumers should re-typecheck after upgrading.

## 1.3.0

### Minor Changes

- 32badb3: Add 9 new model pricing entries and reconcile the Notion drift-check flag (id `3a31040c1cf481518f7eee67b8a16206`) against official provider pricing pages, verified live 2026-07-25.

  **New models:**

  - `claude-fable-5`, `claude-opus-5`, `claude-sonnet-5`, `claude-mythos-5` (provider: `anthropic`) — $10/$50 (Fable, Mythos), $5/$25 (Opus), $3/$15 (Sonnet), input/output per 1M tokens, with matching 5-min/1-hour cache rates. `claude-sonnet-5` is priced at the standard rate, not the temporary $2/$10 introductory rate active through 2026-08-31 — intentional, future-safe choice.
  - `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna` (provider: `openai`) — $5/$30, $2.5/$15, $1/$6 respectively. All carry `hasInvisibleReasoningTokens: true`. No long-context tier added for `gpt-5.6-sol` — the >272K-token rate seen on third-party trackers is unconfirmed on the official page.
  - `gemini-3.6-flash`, `gemini-3.5-flash-lite` (provider: `gemini`) — $1.5/$7.5 and $0.3/$2.5 respectively.

  **Metadata cleanup (no price changes on existing entries):**

  - Re-verified live and refreshed `verifiedAt` to 2026-07-25 for all Anthropic, Gemini, and Perplexity entries, plus OpenAI `gpt-5.5`/`gpt-5.5-pro`/`gpt-5.4`/`gpt-5.4-mini`/`gpt-5.4-nano`/`gpt-5.4-pro`/`gpt-5.3-codex` and DeepSeek `deepseek-v4-flash`/`deepseek-v4-pro`. Zero price drift found on any existing entry.
  - Removed the stale header note claiming `deepseek-v4-pro` has an active promotional discount — that promo expired 2026-05-31 and the table price already reflects the no-promo rate. The note lived in `pricing/sync-bundled.mjs`'s generated-header template, not in `src/table.ts` directly.
  - All data changes (new entries + `verifiedAt` refreshes + `versionedAt` bump) were applied to `pricing/table.json`, the real canonical source, and `src/table.ts` was regenerated via `node pricing/sync-bundled.mjs`. An earlier commit on this branch had incorrectly hand-edited `src/table.ts` directly and rewritten its header to falsely claim there was no pipeline — that was based on incomplete exploration that missed `pricing/table.json` + `pricing/sync-bundled.mjs` at the monorepo root. This commit corrects it: `src/table.ts` is auto-generated again, `pricing/table.json` is the source of truth, and `node pricing/sync-bundled.mjs --check` passes. No numeric drift between the mistaken hand-edit and the newly-generated data.
  - `versionedAt` bumped 2026-06-04 → 2026-07-25.

  **False positives from the automated drift check, not acted on:** `claude-opus-4-8`/`claude-sonnet-4-6`/`claude-haiku-4-5` were already present in the table. "Sol" and "Luna" turned out to be GPT-5.6 tiers, not standalone models, and are captured above. `deepseek-chat-v3-1` does not exist — V4 superseded V3.1, and `deepseek-chat`/`deepseek-reasoner` were themselves deprecated 2026-07-24 (already reflected via existing `deprecatedAliasFor: 'deepseek-v4-flash'`).

  **Schema addition:** Added an optional `notes?: string` field to `ModelPricing` (`packages/llm-pricing/src/types.ts`) and to the corresponding sub-schema in `pricing/table.schema.json`, so per-model editorial annotations (e.g. "this is the standard rate, not the temporary intro rate") survive `table.json` edits instead of living only as source comments that get lost on regeneration. `pricing/sync-bundled.mjs` passes unknown-to-it fields through transparently (no allowlist), so no generator change was needed. Populated for the 3 entries where a comment was previously lost during this branch's table.json migration: `claude-mythos-5`, `claude-sonnet-5`, `gpt-5.6-luna`. Purely additive, optional field — not consumed by `computeCost()` or any runtime logic.

  No existing model key was deleted or renamed; no breaking type changes. Purely additive — flagging for downstream consumers on caret ranges (GEOAudit, FitCheckerApp, labs) since this ships as a minor bump per this toolkit's Changesets convention.

## 1.2.0

### Minor Changes

- 6ef25a7: Add `gemini-3.5-flash` and `claude-opus-4-8` to the pricing table.

  **New models:**

  - `gemini-3.5-flash` (provider: `gemini`) — $1.50/$9.00/$0.15 (input/output/cacheRead per 1M tokens). GA 2026-05-19. Source: ai.google.dev/gemini-api/docs/pricing.
  - `claude-opus-4-8` (provider: `anthropic`) — pricing per the Anthropic API pricing page. Source URL recorded in `table.ts`.

  No API or behavioral changes. `computeCost` and `resolveModelPricing` return non-zero results for these models; previously they returned `isPartial: true, total: 0` (unknown model).

## 1.1.0

### Minor Changes

- cf4dcb2: Add pluggable `PricingLogger` for diagnostic events; default routes structured JSON to stdout.

  **Why.** `console.warn` writes to stderr, and Railway (plus most stream-classifying log ingesters) labels every stderr line as `severity: error`. The date-strip fallback path is a successful pricing resolution — emitting it as a "warning" produced 20–40 false errors per day across Railway-hosted consumers. Hard-coding a JSON-to-stdout format inside the library would solve that for Railway but force the choice on CLI/dev consumers who want human-readable stderr.

  **What.**

  - New `setPricingLogger(logger | null)` export and `PricingLogger` type. Pass an implementation to integrate with your app logger (pino, winston, Datadog, OpenTelemetry); pass `null` to restore the default.
  - New default logger emits `console.log(JSON.stringify({ level: 'warn', event, ...data }))` — structured JSON, written to stdout. Railway and similar ingesters classify by the `level` field, not by stream.
  - Four stable event names: `pricing_deprecated_alias`, `pricing_date_strip_fallback`, `pricing_unknown_model`, `pricing_fetch_failed`. Payload shapes documented in the README.

  **Behavior change to flag.**

  - The `fetchRemoteTable` fail event was previously emitted with `event: 'llm_pricing_fetch_failed'`. It is now `pricing_fetch_failed` (aligned with the rest of the namespace). Update any log alerts or dashboards keyed on the old name.
  - All four diagnostic types now land on **stdout** instead of stderr. Tooling that grep'd stderr to surface llm-pricing warnings should switch to grepping the event names, or call `setPricingLogger()` to route back to stderr.

  No code-change required for consumers. Existing callers automatically benefit from the Railway-friendly default after upgrade.

## 1.0.0

### Major Changes

- 7ac1d59: Graduate to 1.0.0. No API or behavioral changes — `computeCost`, `resolveModelPricing`, `fetchRemoteTable`, `DEFAULT_PRICING_TABLE`, and the `LlmCost` / `PricingTable` / `Provider` type exports are all stable since 0.3.0. This release shifts semver discipline from pre-1.0 (where Changesets treats every minor as breaking for peer-dep consumers) to stable 1.x. Future pricing-table refreshes and model additions ship as 1.x minors with no consumer cascade.

## 0.4.0

### Minor Changes

- 82624de: Add 7 new OpenAI 5.1/5.2/5.3 family models to the pricing table.

  **New models:**

  - `gpt-5.1` — $1.25/$10.00/$0.125 (input/output/cacheRead per 1M tokens)
  - `gpt-5.1-codex-mini` — $0.25/$2.00/$0.025
  - `gpt-5.2` — $1.75/$14.00/$0.175
  - `gpt-5.2-pro` — $21.00/$168.00/$2.10
  - `gpt-5.2-codex` — $1.75/$14.00/$0.175
  - `gpt-5.3-chat-latest` — $1.75/$14.00/$0.175 (canonical API ID; no bare `gpt-5.3` in `/v1/models`)
  - `gpt-5.3-codex` — $1.75/$14.00/$0.175

  Model IDs empirically confirmed via OpenAI `/v1/models` on 2026-05-18. Dated variants
  (`gpt-5.1-2025-11-13`, `gpt-5.2-2025-12-11`, `gpt-5.2-pro-2025-12-11`) resolve via the
  existing date-strip fallback in `resolveModelPricing`.

  Pricing source: portkey.ai/models/openai — multi-aggregator convergence (portkey.ai, tldl.io,
  inworld.ai, helicone.ai), cross-referenced against OpenAI pricing page. Confidence: Medium.

## 0.3.0

### Minor Changes

- 8eec1a6: Add 13 missing models to the pricing table and fix dated model ID cost-tracking leak.

  **New models:**

  - Anthropic: `claude-opus-4-5`, `claude-sonnet-4-5`
  - OpenAI: `gpt-5.4-nano`, `gpt-5.4-pro`, `o3-mini`, `o3-pro`, `o1`, `o1-mini`, `gpt-4o`, `gpt-4o-mini`
  - Gemini: `gemini-3.1-pro` (non-preview), `gemini-3-flash-preview`, `gemini-2.5-flash-lite`

  **Date-strip fallback in `resolveModelPricing`:** When an exact model ID lookup fails, strips trailing date suffixes (`-YYYY-MM-DD`, `-YYYYMMDD`, `-YYYY-MM`) and retries with the base alias. Fixes a production cost-tracking leak where the OpenAI Responses API returns dated model IDs (e.g. `gpt-5.4-mini-2026-03-17`) that previously fell through to `{ total: 0, isPartial: true }`.

  **Warn-once for noisy paths:** All three console.warn paths (deprecated alias, unknown model, date-strip fallback) now fire at most once per unique `(provider, model)` pair per process lifetime. Prevents log spam in high-volume callers.

  **Follow-up (out of scope):** DeepSeek cache-read price change from 2026-04-26 — tracked separately. `@diabolicallabs/llm-client` has no source change in this release; the `^0.2.0` optional peer-dep range does not include `0.3.0` (pre-1.0 caret behaviour). GEOAudit's direct `@diabolicallabs/llm-pricing: "^0.2.0"` dependency will also need a manual bump to `^0.3.0` to pick up this fix.

## 0.2.0

### Minor Changes

- 13248b9: feat: add fetchRemoteTable helper for opt-in remote pricing source. Stale-while-revalidate cache (24h default TTL), schema validation, fail-safe fallback to bundled DEFAULT_PRICING_TABLE. Never throws. Exports clearPricingCache() for testing.

## 0.1.0

### Minor Changes

- 968a9ec: Initial release of `@diabolicallabs/llm-pricing@0.1.0`. Ships default pricing table (Anthropic, OpenAI, Gemini, DeepSeek, Perplexity — verified 2026-05-13), `computeCost()` with Gemini long-context tiering, Anthropic cache math, deprecated DeepSeek alias resolution with console.warn, o-series and sonar-deep-research partial-cost flags, and `pnpm pricing:verify` diagnostic script against Perplexity sonar.
