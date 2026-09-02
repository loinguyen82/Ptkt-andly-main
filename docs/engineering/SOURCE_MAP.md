# PTKT Engineering Bible Source Map

This map records which deeper source to consult when `ENGINEERING_BIBLE.md` is not sufficient. The books provide engineering principles; they do not define TrendSpider product behavior.

**Source audit baseline:** 2026-09-03.

Before opening a full book, read `BOOK_SOURCE_MANIFEST.md` and the matching file under `book-indexes/`. Those files identify the exact user-supplied Markdown filename, source quality/edition, checksum and chapter/item headings to retrieve from ChatGPT File Library.

## Code Complete, 2nd Edition — Steve McConnell

Current deep-source file:

- Library filename: `code-complete.md`
- Index: `book-indexes/code-complete.md`

Use for:

- construction-level complexity;
- routines/modules and data/control structure clarity;
- defensive programming and assertions;
- naming/scope/lifetime;
- debugging and developer testing;
- measured code tuning.

PTKT relevance: engine implementation clarity, provider/parser boundaries, chart adapters, defensive runtime checks, targeted optimization.

## Refactoring — Martin Fowler

Current user-supplied deep-source file:

- Library filename: `refactoring.md`
- Index: `book-indexes/refactoring.md`
- Verified supplied edition: original/first-edition structure, not the 2018 second edition.

Use for:

- behavior-preserving change;
- small refactoring steps;
- code smells as investigation prompts;
- extraction/encapsulation/moving behavior;
- building tests before risky restructuring.

PTKT relevance: separating engine/presentation responsibilities, reducing coupling without changing formulas, safely reorganizing large UI/engine modules.

When citing or reasoning from the current Library copy, do not call it the second edition. If a second-edition source is supplied later, update `BOOK_SOURCE_MANIFEST.md` and this index before treating it as the current deep source.

## Effective TypeScript, 2nd Edition — Dan Vanderkam

Current deep-source file:

- Library filename: `effective-typescript.md`
- Index: `book-indexes/effective-typescript.md`

Especially relevant areas:

- valid-state type design;
- nullability and discriminated unions;
- `unknown` vs `any`;
- runtime/type boundaries;
- exhaustiveness;
- public API types;
- strictness and runtime environment accuracy.

PTKT relevance: market/provider DTOs, analysis engine result unions, optional/partial evidence, browser/Cloudflare boundaries.

## Designing Data-Intensive Applications — Martin Kleppmann

Current user-supplied deep-source file:

- Library filename: `designing-data-intensive-applications.md`
- Index: `book-indexes/designing-data-intensive-applications.md`
- Source identifies itself as a first-edition early-release/unfinalized export.
- Available Markdown ends with Chapter 11, `Stream Processing`; final-edition Chapter 12 is not present.

Use for:

- authoritative vs derived state;
- schema/encoding evolution;
- transactions/isolation/concurrency;
- partial network failure and ambiguous outcomes;
- event ordering, replay and deduplication;
- consistency and coordination trade-offs.

PTKT relevance: Futures Demo/Supabase authoritative state, idempotent mutations, replay/event ordering, provider failure behavior and snapshot consistency.

Do not claim full final-edition DDIA coverage from this supplied Markdown. If a decision needs material outside its available chapters, use an authorized current source or state that the deeper source is unavailable.

## Software Engineering at Google

Current deep-source file:

- Library filename: `software-engineering-at-google.md`
- Index: `book-indexes/software-engineering-at-google.md`

Official online edition:

- https://abseil.io/resources/swe-book/html/toc.html

Use for:

- engineering over time;
- canonical project rules;
- small changes/code review;
- documentation;
- testing strategy and brittle-test avoidance;
- dependency/build/CI practices;
- API evolution and maintainability.

PTKT relevance: keeping `AGENTS.md` and this Bible canonical, preserving small diffs, choosing stable test contracts, maintaining changeability without speculative architecture.

Prefer the current official Abseil edition when freshness or exact public wording matters; use the supplied Markdown for stable targeted reading.

## Deep-source retrieval protocol

Normal coding tasks use the distilled Bible first. When deeper reading is genuinely needed:

```text
root cause known
  -> RULE_ROUTER.md
  -> relevant ENGINEERING_BIBLE.md rules
  -> choose source in this SOURCE_MAP
  -> BOOK_SOURCE_MANIFEST.md
  -> matching book-indexes/<book>.md
  -> search exact Library filename + exact chapter/item heading
  -> read only the smallest relevant section
```

If the expected Library file cannot be retrieved, do not claim to have read it. Continue with the distilled rules/current official sources where sufficient, and explicitly report that the deeper book source was unavailable when it materially limits the decision.

## Current TrendSpider first-party material

Preferred product reference:

- https://help.trendspider.com/

Use for desired chart/technical-analysis behavior only. Never claim private algorithm equivalence when TrendSpider has not documented it.

## Current provider/platform sources

When behavior is versioned or operationally volatile, prefer current official docs for:

- Binance APIs and symbol/precision semantics;
- Cloudflare Pages/Workers;
- Supabase/Postgres;
- React/Vite/TypeScript runtime behavior;
- other providers actually used by the affected path.

## Living security source

Use current OWASP ASVS/Cheat Sheet guidance for auth, authorization, secrets, untrusted URLs/input and server/client boundaries.

## Precedence reminder

Books do not override:

1. user's current explicit requirement;
2. `AGENTS.md` project separation and invariants;
3. current first-party TrendSpider behavior for the intended TA/product contract;
4. actual repository/runtime/provider evidence;
5. current official external API/platform contracts.

Read the original source only when a difficult engineering decision needs deeper context or when maintaining/auditing this Bible. Normal coding tasks should use the distilled rules plus `RULE_ROUTER.md`.
