# AGENTS.md

This file is the repository entry point for coding agents working on SpiderTrade / Ptkt-andly.
Read it before making any code change.

## 1. Project identity

This repository is a Vite 6 + React 18 + TypeScript trading-analysis dashboard.

Core principles:

- The product analyzes market data. It must not silently turn into a live Binance order-execution system.
- Binance Futures market data is the canonical market-data family used by the dashboard and engine/replay work unless an existing module explicitly documents another source.
- Cloudflare Pages is the canonical production target. `functions/` is part of the production application and must not be removed or bypassed casually.
- Netlify configuration is compatibility-only. Do not assume Netlify supports every production feature.
- Futures Demo is paper trading. Server-side logic owns execution price, fills, TP/SL, liquidation, state versioning, and idempotent commits when using the remote backend.
- Analysis correctness is more important than cosmetic agreement with a chart screenshot.

## 2. Source priority

When sources disagree, use this order:

1. The user's current explicit request.
2. The nearest applicable `AGENTS.md` for the file being changed.
3. Executable contracts in the repository: tests, types, schemas, migrations, API contracts, and configuration that define actual current behavior.
4. Current implementation and its call/data flow.
5. `README.md` and feature-specific documentation that exists in this repository.
6. Current official provider/framework documentation when behavior depends on an external API, library, platform, security control, or version.
7. Engineering books, notes, prior discussions, historical docs, and general engineering knowledge.

Do not invent a missing project spec or treat a remembered/old document as current source of truth unless it exists in this repository and still matches the implementation.

## 3. Mandatory workflow before editing

For every repository coding task:

1. Locate and read all applicable `AGENTS.md` files from repository root down to the affected path.
2. Read the relevant existing docs named by those files or by the affected feature.
3. Inspect the actual code path that owns the behavior.
4. Inspect nearby tests before changing implementation.
5. Inspect relevant types, config, schema/migrations, adapters, and runtime boundaries.
6. Reproduce or otherwise prove the reported behavior whenever practical.
7. Identify the behavior owner and root cause before modifying code.
8. State the invariants that the fix must preserve.
9. Make the smallest correct change at the owner layer.
10. Add or update focused regression coverage when behavior changes.
11. Verify from near to far.
12. Stop when the requested requirement is satisfied and sufficiently verified.

Do not start by editing the first file whose name resembles the symptom.

## 4. Root-cause and ownership rules

Trace the real flow before deciding where to patch.

Typical flows include:

```text
Binance/provider data
  -> parser/adapter
  -> engine
  -> integration/composer
  -> API/state
  -> chart/UI
```

and:

```text
Browser
  -> Cloudflare Pages Function
  -> provider/backend
  -> response/state
  -> UI
```

Examples of ownership:

- Wrong raw market values -> market-data fetch/parser/adapter owner.
- Missing or truncated Binance replay evidence -> replay/fetch owner, not chart code.
- Correct engine output but wrong rendered line/label -> chart adapter/UI owner.
- Correct engine levels missing from combined analysis -> integration/adapter/composer owner.
- Duplicate source strength in confluence -> independence/composer semantics owner, not the underlying Fib/Pivot/Ichimoku formulas.
- Paper-order race, duplicate commit, or stale mutation -> server/RPC/state-version/idempotency owner.

Prefer fixing the owner rather than compensating downstream.

## 5. Trading-analysis invariants

Changes to analysis engines, replay, market data, or integration must explicitly consider these invariants.

### 5.1 Data provenance

- Keep symbol, venue/source, timeframe, timestamps, and candle/trade semantics explicit.
- Do not mix Spot and Futures data silently.
- Do not substitute another venue because its values look similar.
- Preserve tick-size/price precision semantics where the engine depends on them.
- If a provider response can paginate or truncate, prove completeness rather than assuming one response is the full dataset.
- Never return knowingly partial evidence as if it were complete.

### 5.2 Time and causality

- Do not introduce look-ahead bias.
- A pivot/swing/anchor that requires future bars for confirmation may only become available at its real confirmation point.
- Closed-candle-only logic must not consume the active candle unless the owning contract explicitly allows it.
- Replay/event classification must respect actual event order, not only candle extrema when trade ordering matters.
- Keep cutoff/confirmation timestamps stable through adapters and snapshots.

### 5.3 Fib / Pivot / Ichimoku / Trendline

- Do not change formulas, anchor rules, confirmation rules, or level orientation merely to make a screenshot look better.
- First verify input data and upstream anchor/pivot selection.
- Preserve the distinction between engine calculation, chart projection, integration adapters, and confluence scoring.
- Levels from one correlated source family must not accidentally become multiple independent confirmations unless the current contract explicitly says they are independent.
- Do not collapse distinct evidence identities merely because their clustering source is shared.

### 5.4 Reaction / replay evidence

- A near miss is not a touch unless it is within the configured tolerance.
- If rejection/break classification depends on which threshold is reached first, preserve event order.
- Real-market fixtures are regression evidence, not proof of a durable trading edge or a probability claim.
- Do not rewrite production engine logic just to force a historical fixture to pass; first verify whether the fixture, data window, or first-touch timestamp is wrong.

## 6. Futures Demo / Supabase invariants

When touching `supabase/`, remote Futures Demo, auth-backed state, or engine snapshot persistence:

- Client code must not be allowed to choose an authoritative execution/fill/mark price when the server owns that value.
- Preserve optimistic `state_version` behavior where used.
- Preserve idempotency for order/cancel/close/tick/reset flows.
- Verify concurrent mutation failure paths, not only the happy path.
- Never expose Supabase service-role/secret keys to browser code or `VITE_*` variables.
- Do not weaken RLS/RPC/server-key boundaries to make a test pass.
- Local paper-wallet fallback behavior must not be removed unless the user explicitly requests a product-flow change.

## 7. Cloudflare / API / Sidekick invariants

When touching `functions/`, provider calls, Sidekick, or deployment config:

- Cloudflare Pages is the canonical production target.
- Keep production endpoints under `functions/` intact unless the task specifically changes their contract.
- Do not move server secrets into client-visible variables.
- For rate limiting, provider APIs, Binance endpoints, Supabase behavior, or Cloudflare behavior, consult current official documentation when correctness depends on current platform semantics.
- Preserve explicit request deadlines/timeouts. Do not hide provider/backend errors by returning fabricated success data.
- A fallback may improve availability, but it must not silently change data semantics.

## 8. UI rules

For React/chart/UI fixes:

- First prove whether the underlying engine/API value is correct.
- Preserve user preferences across hide/show, remount, refresh, and adapter update flows where the existing UX promises persistence.
- Do not change engine formulas to solve presentation bugs.
- Add focused UI/adapter regression coverage for stateful visibility, labels, selection, or rendering behavior.
- Keep mobile and desktop behavior in mind, but do not refactor unrelated layout while fixing one visual defect.

## 9. Use of engineering books and notes

Engineering books/notes are tertiary references, not repository law.

Rules:

- Do not read an entire book for every task.
- Search or open only the section relevant to the identified problem.
- Do not use a book before you understand the repository's actual owner and root cause.
- Never let a generic architecture pattern override a simpler project-native solution.
- Do not add queues, caches, services, event sourcing, new state layers, or abstractions merely because a book recommends them in a broader context.
- If the repository contains book files or engineering notes, discover their actual paths before referencing them; do not invent paths.

Suggested routing:

- TypeScript type design, unsafe casts, API typing -> Effective TypeScript-style guidance.
- Concurrency, consistency, transactions, idempotency, distributed state -> DDIA-style guidance.
- Testing, ownership, maintainability, dependency discipline, large refactors -> Software Engineering at Google-style guidance.
- Provider/framework behavior -> current official documentation outranks books.
- Trading formulas and project-specific engine semantics -> repository code/tests/docs outrank all general books.

## 10. Change discipline

Prefer the smallest correct change.

Do:

- Reuse existing functions and abstractions.
- Patch the owner layer.
- Preserve public contracts unless the request requires a contract change.
- Add a regression test close to the affected owner.
- Keep data errors visible and diagnosable.

Do not:

- Refactor unrelated modules.
- Rename broad APIs during a bugfix without need.
- Add dependencies for a problem the current stack can solve cleanly.
- Weaken tests or assertions to make CI green.
- Catch and suppress backend/data errors without an explicit product contract.
- Change business/trading behavior incidentally.
- Tune magic numbers from one screenshot or one historical case without a defined contract.

## 11. Verification ladder

Use the narrowest useful checks first, then expand according to risk.

Available commands:

```bash
npm run typecheck
npm run typecheck:strict-runtime
npm test
npm run lint
npm run build
npm run test:e2e
npm run verify
```

`npm run verify` is the full handoff suite and runs lint, strict runtime typecheck, tests, build/typecheck, and Playwright acceptance tests.

Recommended order:

1. Focused test(s) for the changed owner.
2. Typecheck relevant application/runtime boundary.
3. Related integration tests.
4. `npm test` when the change can affect shared engine/application behavior.
5. `npm run build` for application/build-boundary changes.
6. `npm run test:e2e` for user-flow or rendering changes.
7. `npm run verify` before broad handoff, risky cross-cutting changes, or when explicitly requested.

Do not claim a production fix from typecheck alone.

## 12. Risk-specific verification

### Market-data / provider changes

Verify:

- exact endpoint/parameters;
- pagination/truncation behavior;
- time-window inclusivity/exclusivity;
- ordering and deduplication;
- malformed/empty/error responses;
- cancellation/deadline behavior;
- no silent cross-source substitution.

### Engine/replay changes

Verify:

- deterministic unit cases;
- at least one regression for the reported failure;
- time/confirmation causality;
- no look-ahead;
- precision/tick/tolerance handling;
- integration adapter output when downstream consumers are affected.

### Persistence/concurrency changes

Verify:

- idempotent retries;
- stale version rejection/conflict behavior;
- duplicate concurrent requests;
- rollback/failure behavior;
- authorization boundary.

### UI/chart changes

Verify:

- initial render;
- update/re-render;
- hide/show or enable/disable cycles when applicable;
- preserved preferences;
- API/engine values are unchanged unless intended;
- affected browser acceptance path when warranted.

## 13. Documentation discipline

- Update documentation when a public contract, deployment requirement, invariant, or operator workflow changes.
- Do not update docs for implementation details that remain internal and obvious from code.
- Historical empirical reports should state what was observed and must not be rewritten into probability/edge claims.
- Keep dates, symbols, venue/source, timeframe, and evidence provenance explicit in empirical trading notes.

## 14. Completion report

When finishing a code task, report concisely:

- root cause;
- owner/module changed;
- smallest fix applied;
- tests/verification run and result;
- any remaining risk or unverified production dependency.

If the failure could not be reproduced or an external dependency could not be verified, say so explicitly instead of declaring the issue fixed.

## 15. Stop conditions

Stop when all are true:

- The user's requested behavior is satisfied.
- The root cause, not only the symptom, is addressed when a defect was reported.
- Relevant invariants still hold.
- Verification is proportionate to the risk and passes.
- No unrelated refactor is needed.

Do not continue improving adjacent code after these conditions are met.

---

# Appendix A — Fast routing by symptom

| Symptom | Inspect first | Common owner candidates |
| --- | --- | --- |
| Wrong/missing candle or trade data | request + parser + provider contract | market-data adapter/provider |
| Replay stops early / incomplete evidence | fetch window, limits, pagination, dedupe | replay fetch adapter |
| Pivot/Fib line mathematically wrong | input period/anchor -> formula -> projection | engine first, chart only after engine is proven |
| Correct chart but missing Four-tab/confluence level | engine output vs integration adapter | `src/integration/*` |
| Confluence score too high from nearby related levels | independence keys/source-family semantics | integration/composer |
| Label/visibility preference resets | chart adapter state/update cycle | engine chart adapter/UI |
| Historical reaction fixture looks wrong | first touch, tick tolerance, event order, source data | fixture/replay before production formula |
| Paper order duplicates or overwrites state | idempotency + state version + RPC | server/Supabase mutation owner |
| Production-only API failure | Pages Function + env/secrets + provider response | `functions/` / production config |

# Appendix B — Fast routing by knowledge source

| Problem | Primary source | Secondary reference |
| --- | --- | --- |
| Project behavior | code + tests + schema/config | repo docs |
| Binance request semantics | existing adapter/tests | current official Binance docs |
| Cloudflare runtime/deploy | repo Pages config/functions | current official Cloudflare docs |
| Supabase auth/RLS/RPC | migrations + server/client boundary | current official Supabase docs |
| TypeScript typing | types + callers + tests | TypeScript docs / Effective TypeScript guidance |
| Concurrency/idempotency | schema/RPC/state flow + tests | DDIA-style guidance |
| Test/refactor strategy | owner code + regression need | Google SWE-style guidance |
| Trading formula/anchor semantics | project engine/tests/empirical docs | external material only when user explicitly asks for research |

# Appendix C — Repository commands

```bash
npm install
npm run dev
npm run typecheck
npm run typecheck:strict-runtime
npm test
npm run lint
npm run build
npm run test:e2e
npm run verify
```
