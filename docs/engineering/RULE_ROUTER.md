# PTKT Engineering Bible Rule Router

Use this router after the root-cause category is known. Read only the relevant rules from `ENGINEERING_BIBLE.md`; open `SOURCE_MAP.md` and deeper sources only when needed.

## Trendline / Fibonacci / Pivot / Ichimoku / MTFA / reaction logic

Read:

- ENG-001 to ENG-008.
- ENG-011 to ENG-017.
- ENG-041 to ENG-048.
- ENG-051 to ENG-056 when provider data participates.
- ENG-105 to ENG-112.

Also inspect current first-party TrendSpider material for the exact intended feature.

Required invariants: no look-ahead; explicit confirmation time; source/venue/timeframe provenance; precision/tolerance correctness; formula correctness kept separate from trading-edge claims.

## Binance / market-data / replay

Read:

- ENG-014 to ENG-017.
- ENG-045, ENG-048.
- ENG-051 to ENG-056.
- ENG-071 to ENG-076.
- ENG-109 to ENG-111.

Check current Binance official docs when endpoint semantics, pagination, timestamps, ordering or precision matter.

Required invariants: no silent Spot/Futures substitution; complete history when claimed; explicit ordering/deduplication; malformed/partial provider responses fail honestly.

## Futures Demo / Supabase / state mutation

Read:

- ENG-013 to ENG-017.
- ENG-058 to ENG-064.
- ENG-071 to ENG-076.
- ENG-109 to ENG-112.
- ENG-121 to ENG-126.

Required invariants: server/RPC owns authoritative fill/mark/state where designed; `state_version`/idempotency semantics survive duplicate/concurrent mutations; local fallback is not removed incidentally.

## TypeScript / DTO / engine result contracts

Read:

- ENG-029 to ENG-036.
- ENG-034 specifically for shared/public DTOs.
- ENG-105 to ENG-110.

Deep source: Effective TypeScript when casts, `any`, nullability, discriminated unions or runtime validation are the engineering question.

## UI / chart / TrendSpider-like interaction

Read:

- ENG-002 to ENG-006.
- ENG-014 to ENG-017.
- ENG-046.
- ENG-081 to ENG-084.
- ENG-105 to ENG-112.

Inspect the corresponding TrendSpider UI/help behavior when PTKT is intended to follow it.

Required invariant: prove engine/API values first; do not change formulas to solve rendering/state bugs.

## Provider/API/Sidekick/Cloudflare

Read:

- ENG-014 to ENG-017.
- ENG-051 to ENG-056.
- ENG-071 to ENG-076.
- ENG-121 to ENG-126.

Use current official provider/Cloudflare docs for live contracts. Never fabricate successful data to hide provider failure.

## Refactor / cleanup / optimization

Read:

- ENG-001 to ENG-008.
- ENG-093 to ENG-098.
- ENG-105 to ENG-112.

Deep sources: Refactoring 2e for transformations, Code Complete 2e for construction/complexity, Software Engineering at Google for maintainability and small-change discipline.

Required invariant: preserve observable behavior unless the task explicitly changes it; measure before performance complexity; stop when the present requirement is satisfied.

## Tests / CI / E2E

Read:

- ENG-105 to ENG-112.
- ENG-017 when production/deployment identity matters.
- ENG-125, ENG-126 for production verification.

Stable contract rule: assert engine/API/UX behavior and invariants, not incidental wording/DOM/internal structure unless that detail is the product contract.

## Security / secrets / auth

Read:

- ENG-121 to ENG-124.
- ENG-030 for untrusted runtime data.
- ENG-058 to ENG-061 for protected authoritative mutations.

Use current OWASP and current Supabase/Cloudflare guidance for implementation details.

## Book-reading rule

Do not read whole books for routine tasks.

```text
root cause known
  -> choose category above
  -> read relevant Bible rules
  -> if rule is insufficient, consult SOURCE_MAP
  -> read only the needed book chapter/item
```

TrendSpider is a product-behavior source, not an engineering book. Engineering books are implementation-quality sources, not trading-strategy specifications.
