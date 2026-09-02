# PTKT Engineering Bible Source Map

This map records which deeper source to consult when `ENGINEERING_BIBLE.md` is not sufficient. The books provide engineering principles; they do not define TrendSpider product behavior.

**Source audit baseline:** 2026-09-02.

## Code Complete, 2nd Edition — Steve McConnell

Use for:

- construction-level complexity;
- routines/modules and data/control structure clarity;
- defensive programming and assertions;
- naming/scope/lifetime;
- debugging and developer testing;
- measured code tuning.

PTKT relevance: engine implementation clarity, provider/parser boundaries, chart adapters, defensive runtime checks, targeted optimization.

## Refactoring, 2nd Edition — Martin Fowler

Use for:

- behavior-preserving change;
- small refactoring steps;
- code smells as investigation prompts;
- extraction/encapsulation/moving behavior;
- building tests before risky restructuring.

PTKT relevance: separating engine/presentation responsibilities, reducing coupling without changing formulas, safely reorganizing large UI/engine modules.

## Effective TypeScript, 2nd Edition — Dan Vanderkam

Especially relevant areas:

- valid-state type design;
- nullability and discriminated unions;
- `unknown` vs `any`;
- runtime/type boundaries;
- exhaustiveness;
- public API types;
- strictness and runtime environment accuracy.

PTKT relevance: market/provider DTOs, analysis engine result unions, optional/partial evidence, browser/Cloudflare boundaries.

## Designing Data-Intensive Applications, 1st Edition — Martin Kleppmann

Use for:

- authoritative vs derived state;
- schema/encoding evolution;
- transactions/isolation/concurrency;
- partial network failure and ambiguous outcomes;
- event ordering, replay and deduplication;
- consistency and coordination trade-offs.

PTKT relevance: Futures Demo/Supabase authoritative state, idempotent mutations, replay/event ordering, provider failure behavior and snapshot consistency.

## Software Engineering at Google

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
