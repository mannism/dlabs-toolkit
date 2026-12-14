---

## "@diabolicallabs/llm-pricing": minor

Sync the pricing table to the price book ledger as of 2026-12-14.

- Price changes: `gpt-5.6-sol` is 5/30 from 2026-12-01 (promotional 4/20 ended; cache read 0.50, cache write 6.25, long context 10/45/1.00); `gemini-4-carbon` and `gemini-4-argon` are 4/20 (cache read 0.20) from 2026-12-01 (introductory 2/10 ended); `o1-mini` corrected to 1.10/4.40.
- `gemini-2.5-pro` and `gemini-2.5-flash` shut down 2026-12-01 and now bill as `gemini-3.8-flash` and `gemini-3.5-flash-lite` (`deprecatedAliasFor` set; `gemini-2.5-pro` rates changed to match).
- New models: `gpt-6.3-astra`, `gpt-5.6-cyber`, `gpt-5.5-cyber-preview`, `gpt-rosalind-research`, `gpt-rosalind-discovery`, `gpt-6-astra-law`, `gemini-4-neon`.
- `grok-build-0.1` is retired (row kept for back-compat).
- Notes, source URLs and `verifiedAt` refreshed on 77 other rows; no other rate changed.
