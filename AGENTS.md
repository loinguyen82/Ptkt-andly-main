# AGENTS.md

This file is the mandatory repository entry point for coding agents working on `Ptkt-andly-main`.
Read it before making any code change.

## 0. Identity — do not mix projects

`Ptkt-andly-main` is **not** the separate Spidertrend project.

Never import or rely on Spidertrend master specs, architecture documents, decision registers, engine rules, runtime assumptions, prompts, or remembered project context unless the user explicitly asks for that material in the current task.

For Ptkt-andly, the two external knowledge families are:

1. **TrendSpider's current public product/help material** — product/technical-analysis behavior reference.
2. **The engineering books supplied by the user** — implementation-quality and engineering reasoning reference.

Do not silently substitute another trading project's specification for either of those.

---

## 1. Project baseline

This repository is a Vite 6 + React 18 + TypeScript trading-analysis dashboard.

Current repository facts:

- The product analyzes market data; do not silently turn it into live Binance order execution.
- Binance Futures is the current canonical market-data family used by the dashboard and engine/replay work unless an existing module explicitly documents another source.
- Cloudflare Pages is the canonical production target.
- `functions/` is part of the production application.
- Netlify configuration is compatibility-only and must not be treated as the full production target.
- Futures Demo is paper trading; server-side logic owns authoritative execution/fill/mark values, state versioning, and idempotent commits when using the remote backend.
- Analysis correctness is more important than cosmetic agreement with one screenshot.

Repository commands:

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

`npm run verify` is the full handoff suite: lint, strict runtime typecheck, tests, build/typecheck, and Playwright acceptance tests.

---

## 2. Source priority

Use different authorities for **desired product behavior** and for **implementation evidence**.

### 2.1 Desired product / technical-analysis behavior

When the task concerns charting or technical-analysis behavior intended to follow TrendSpider, use this order:

1. The user's current explicit request.
2. The nearest applicable `AGENTS.md`.
3. **Current first-party TrendSpider documentation/publicly observable behavior for that exact feature.**
4. Existing Ptkt behavior when TrendSpider does not define the detail or the user wants to preserve the current flow.
5. User-provided engineering books for implementation principles only.

An existing Ptkt test or implementation can be wrong relative to a newly verified TrendSpider behavior. Do not preserve a bug merely because a test currently encodes it.

### 2.2 Implementation / debugging evidence

To find the root cause and decide where to patch, use this order:

1. The user's current explicit request.
2. The nearest applicable `AGENTS.md`.
3. Actual repository code, tests, types, schemas, migrations, config, fixtures, logs, and runtime evidence.
4. `README.md` and feature-specific project documentation that actually exists in this repository.
5. Current official provider/framework/platform documentation when an external contract is involved.
6. Relevant sections of the user's engineering books.
7. General engineering knowledge.

Do not invent a missing project spec or treat remembered documents from another project as source of truth.

---

## 3. TrendSpider is the default product reference

For technical-analysis features, agents should proactively inspect the relevant current TrendSpider first-party material; the user does not need to write `@Web search` every time.

Preferred first-party source:

- `https://help.trendspider.com/`

Relevant areas include, depending on the task:

- Automated Technical Analysis
- Automated Trendline Detection
- Trendline settings/filtering
- Automated Fibonacci Retracements
- Multi-Timeframe Analysis (MTFA)
- chart/interface behavior
- indicators such as Pivot or Ichimoku when the Ptkt feature is intended to follow TrendSpider
- alerts/settings only when the current task touches them

Rules:

1. Prefer first-party TrendSpider documentation over blogs, summaries, screenshots from unknown sources, or generic trading tutorials.
2. Research only the feature needed for the current task; do not crawl all TrendSpider documentation every time.
3. Distinguish:
   - documented TrendSpider behavior;
   - behavior visibly observable in public product material;
   - Ptkt's own implementation choice/inference.
4. Never claim to reproduce a private TrendSpider algorithm exactly when TrendSpider has not publicly specified it.
5. When private internals are unavailable, reproduce the documented/observable contract and make Ptkt's chosen algorithm explicit and testable.
6. Do not tune formulas or magic numbers from one screenshot.
7. Do not broaden a focused task into cloning unrelated TrendSpider features.

TrendSpider defines the target product behavior where it is public. Repository code defines how Ptkt currently implements it. The engineering task is to reconcile the two with the smallest correct change.

---

## 4. Mandatory workflow before editing

For every coding task:

1. Locate and read all applicable `AGENTS.md` files from repository root down to the affected path.
2. Read the relevant existing project docs for the affected runtime or feature.
3. Inspect the actual code path that owns the behavior.
4. Inspect nearby tests before changing implementation.
5. Inspect relevant types, config, schemas/migrations, adapters, fixtures, and runtime boundaries.
6. Reproduce or otherwise prove the reported behavior whenever practical.
7. Identify the behavior owner and root cause before modifying code.
8. For technical-analysis/product behavior, inspect the relevant current TrendSpider first-party material.
9. For changing provider/framework/platform behavior, inspect current official documentation.
10. Only after the problem category is known, consult the relevant section of the engineering books if it adds decision value.
11. State the important invariants the fix must preserve.
12. Make the smallest correct change at the owner layer.
13. Add or update focused regression coverage when behavior changes.
14. Verify from near to far.
15. Stop when the requested requirement is satisfied and sufficiently verified.

Do not begin by editing the first file whose name resembles the symptom.

---

## 5. Root-cause and ownership rules

Trace the real flow before deciding where to patch.

Typical analysis flow:

```text
Binance/provider data
  -> parser/adapter
  -> engine
  -> integration/composer
  -> API/state
  -> chart/UI
```

Typical server flow:

```text
Browser
  -> Cloudflare Pages Function
  -> provider/backend
  -> response/state
  -> UI
```

Examples:

- Wrong raw market values -> market-data fetch/parser/adapter owner.
- Missing/truncated Binance replay evidence -> replay/fetch owner, not chart code.
- Correct engine output but wrong rendered line/label -> chart adapter/UI owner.
- Correct engine levels missing from combined analysis -> integration/adapter/composer owner.
- Duplicate source strength in confluence -> independence/composer semantics owner, not Fib/Pivot/Ichimoku formulas.
- Paper-order race/duplicate commit/stale mutation -> server/RPC/state-version/idempotency owner.

Prefer fixing the owner rather than compensating downstream.

---

## 6. Engineering-book router

The user has supplied engineering references including:

- **Effective TypeScript, 2nd Edition**
- **Designing Data-Intensive Applications (DDIA)**
- **Software Engineering at Google**

These books are an engineering library, not a second product specification.

### 6.1 Effective TypeScript

Use relevant sections for:

- TypeScript API/type design
- unsafe `any` or casts
- narrowing
- DTO/domain type mismatches
- generics and inference
- public type contracts
- maintaining type safety during changes

Do not read it just because the repository uses TypeScript.

### 6.2 Designing Data-Intensive Applications

Use relevant sections for:

- consistency
- concurrency
- idempotency
- retries and duplicate effects
- durable state
- transactions
- event ordering
- distributed coordination
- caches/derived state
- cross-service failure handling

Do not add queues, event sourcing, caches, services, or distributed architecture merely because the book discusses them.

### 6.3 Software Engineering at Google

Use relevant sections for:

- code ownership
- maintainability
- testing strategy
- dependency discipline
- large/risky refactors
- code review quality
- technical debt
- long-term changeability

### 6.4 How to read the books efficiently

Do **not** read whole books for each task.

Use this sequence:

```text
problem/root cause known
  -> classify engineering question
  -> open TOC/index
  -> read only relevant chapter/section
  -> apply only the relevant principle
```

Rules:

- Repository evidence comes before book advice when diagnosing a bug.
- TrendSpider comes before books when deciding intended technical-analysis/product behavior.
- Current official provider/framework docs come before books for versioned external contracts.
- Prefer a correct existing Ptkt pattern over adding a textbook abstraction.
- If local/user-provided copies or an engineering index are available, use those. Do not search for unauthorized book copies online.

---

## 7. Technical-analysis correctness invariants

Changes to Trendlines, Fibonacci, Pivot, Ichimoku, MTFA, replay, reaction logic, or confluence must explicitly consider the relevant invariants.

### 7.1 Data provenance

- Keep symbol, venue/source, timeframe, timestamps, and candle/trade semantics explicit.
- Do not mix Spot and Futures silently.
- Do not substitute another venue because its values look similar.
- Preserve tick-size/price precision semantics.
- If an API can paginate/truncate, prove completeness rather than assuming one response is complete.
- Never return knowingly partial evidence as complete evidence.

### 7.2 Time and causality

- No look-ahead bias.
- A swing/pivot/anchor requiring future bars may only become available at the real confirmation point.
- Closed-candle-only logic must not consume the active candle unless the owning contract explicitly permits it.
- Replay/event classification must preserve real event order when order matters.
- Preserve cutoff/confirmation timestamps through adapters and snapshots.

### 7.3 Engine vs presentation

- Do not change formulas or anchor rules just to make a screenshot look better.
- Verify input data and upstream anchor/pivot selection before changing math.
- Preserve the distinction between engine calculation, chart projection, integration adapters, and confluence scoring.
- A chart bug is not automatically an engine bug.
- An integration bug is not automatically a formula bug.

### 7.4 Independence/confluence

- Levels from one correlated source family must not accidentally become multiple independent confirmations unless the intended model says they are independent.
- Do not collapse distinct evidence identities merely because their clustering source is shared.

### 7.5 Empirical evidence

Keep these separate:

- formula correctness;
- implementation correctness;
- reproduction of a real historical case;
- statistical performance/trading edge.

A few successful fixtures do not prove a durable edge or probability.

---

## 8. Market-data / provider rules

For Binance/provider changes, inspect the actual adapter and current official provider documentation.

Verify where relevant:

- exact endpoint and parameters;
- pagination/truncation behavior;
- inclusive/exclusive time windows;
- ordering and deduplication;
- malformed/empty/error responses;
- timeout/abort behavior;
- symbol and precision metadata;
- no silent cross-source substitution.

Provider documentation defines the external contract. Ptkt code/tests define how this repository currently uses it.

---

## 9. Futures Demo / Supabase invariants

When touching `supabase/`, remote Futures Demo, auth-backed state, or engine snapshot persistence:

- Client code must not choose an authoritative execution/fill/mark price when the server owns it.
- Preserve optimistic `state_version` behavior where used.
- Preserve idempotency for order/cancel/close/tick/reset flows.
- Verify concurrent mutation failure paths, not only happy paths.
- Never expose Supabase service-role/secret keys to browser code or `VITE_*` variables.
- Do not weaken RLS/RPC/server-key boundaries to make a test pass.
- Do not remove local paper-wallet fallback unless the user explicitly requests that product-flow change.

---

## 10. Cloudflare / API / Sidekick invariants

When touching `functions/`, provider calls, Sidekick, or deployment config:

- Cloudflare Pages is the canonical production target.
- Keep production endpoints under `functions/` intact unless the task changes their contract.
- Do not move server secrets into client-visible variables.
- Use current official documentation for Cloudflare, provider APIs, Supabase, and other changing external contracts.
- Preserve explicit request deadlines/timeouts.
- Do not hide backend/provider failures by fabricating successful data.
- A fallback may improve availability, but must not silently change data semantics.

---

## 11. UI / TrendSpider-like UX rules

For React/chart/UI work:

1. Prove whether the underlying engine/API value is correct first.
2. Inspect the relevant current TrendSpider first-party UI/help behavior when Ptkt is intended to follow it.
3. Identify the exact interaction/state behavior to reproduce.
4. Patch the presentation/state owner if the engine is already correct.
5. Preserve user preferences across hide/show, remount, refresh, and adapter updates where the UX promises persistence.
6. Do not alter engine formulas to solve presentation bugs.
7. Add focused UI/adapter regression coverage for stateful visibility, labels, selection, or rendering behavior.
8. Use Playwright when browser interaction is required to prove the behavior.
9. Do not refactor unrelated layout during a focused visual fix.
10. Do not copy proprietary assets/branding or claim undocumented private implementation details.

---

## 12. Smallest-change discipline

Prefer, in order:

1. correct a wrong condition/value;
2. reuse an existing function/type;
3. fix the owner adapter/boundary;
4. adjust configuration when configuration owns the behavior;
5. add a small helper only when it protects a real invariant or removes real duplication;
6. add a new abstraction/dependency/service only when the existing design cannot safely satisfy the requirement.

Do not:

- refactor unrelated modules;
- rename broad APIs during a focused bug fix;
- add dependencies without need;
- weaken tests/assertions to get CI green;
- hide backend/data errors;
- change analysis/business behavior incidentally;
- tune magic numbers from one screenshot or one historical case;
- rewrite an engine when the owner is an adapter or UI layer.

---

## 13. Verification ladder

Verify from near to far.

Recommended order:

1. Focused test(s) for the changed owner.
2. Relevant typecheck.
3. Related integration tests.
4. `npm test` when shared analysis/application behavior can be affected.
5. `npm run build` for application/build-boundary changes.
6. `npm run test:e2e` for user-flow/rendering changes.
7. `npm run verify` for broad handoff or risky/cross-cutting changes.

Do not claim an analysis fix because the project merely compiles.

### Engine/replay changes

Verify:

- deterministic unit cases;
- regression for the reported failure;
- time/confirmation causality;
- no look-ahead;
- precision/tick/tolerance handling;
- adapter/integration output when downstream consumers are affected;
- real-data fixture/replay when the requirement depends on real market behavior.

### Persistence/concurrency changes

Verify:

- idempotent retries;
- stale-version conflicts;
- duplicate concurrent requests;
- rollback/failure behavior;
- authorization boundary.

### UI/chart changes

Verify:

- initial render;
- update/re-render;
- hide/show or enable/disable cycles when applicable;
- preserved preferences;
- engine/API values remain unchanged unless intended;
- affected browser acceptance path when warranted.

---

## 14. Regression-test expectations

Every bug fix should normally add or update a regression test that fails for the identified root cause and passes after the fix, unless testing is genuinely infeasible or the change is documentation-only.

Prefer tests close to the owner:

```text
owner.ts
owner.test.ts
```

Use deterministic fixtures. Real Binance-derived fixtures are appropriate when the bug depends on actual provider behavior or market event order.

Do not modify production logic solely to make a bad historical fixture pass; verify the fixture first when evidence conflicts.

---

## 15. Documentation discipline

- Update docs when a public contract, deployment requirement, invariant, or operator workflow changes.
- Do not invent paths to books/specs that are not present.
- Do not create a fake “master spec” merely to make the repository look organized.
- Historical empirical notes must state symbol, source/venue, timeframe, timestamps, and what the evidence actually proves.
- Do not convert historical observations into probability/edge claims without statistical evidence.

---

## 16. Completion report

When finishing a code task, report concisely:

- root cause;
- owner/module changed;
- smallest fix applied;
- tests/verification run and result;
- any remaining risk or unverified external/production dependency.

If the issue could not be reproduced or an external dependency could not be verified, say so instead of declaring it fixed.

---

## 17. Stop conditions

Stop when all are true:

- the user's requested behavior is satisfied;
- the root cause is addressed for a reported defect;
- verified TrendSpider behavior is matched where that is the requirement;
- relevant invariants still hold;
- verification is proportionate to risk and passes;
- no unrelated refactor is required.

Do not continue improving adjacent code after these conditions are met.

---

# Appendix A — Fast task router

| Task | Inspect first | Product/reference source | Engineering reference | Verification |
| --- | --- | --- | --- | --- |
| Auto Trendline | trendline owner + tests + adapters | current TrendSpider Auto Trendline docs | book only if engineering issue arises | unit -> integration -> chart/replay |
| Auto Fibonacci | Fib owner + anchor/swing logic + tests | current TrendSpider Auto Fib docs | book only if engineering issue arises | deterministic levels -> integration -> chart |
| MTFA | timeframe/data flow + adapters | current TrendSpider MTFA docs | usually none | cross-timeframe tests -> chart/E2E |
| Pivot | `src/pivot-engine/` + adapters/fixtures | current TrendSpider material when matching its feature behavior | usually none; DDIA only for state/event issues | unit -> fixture/replay -> integration |
| Ichimoku | Ichimoku owner + adapter | current TrendSpider material when matching its feature behavior | usually none | unit -> integration -> chart |
| Confluence | `src/integration/` + source adapters | TrendSpider only if product semantics are being matched | Google SWE/DDIA only if relevant | focused integration tests |
| Chart/UI | component/chart adapter/state | current TrendSpider help/public behavior | none by default | adapter/component -> Playwright |
| TypeScript contract | types + caller/callee + tests | not TrendSpider | Effective TypeScript | typecheck -> focused tests |
| Concurrency/idempotency | schema/RPC/state flow | not TrendSpider | DDIA | concurrency/failure -> integration |
| Large refactor | actual owner architecture + tests | product behavior must remain intact | Software Engineering at Google | focused -> broad verify |
| Binance data bug | fetcher/parser + fixtures | current official Binance docs | DDIA only if consistency/event-order issue | parser/unit -> real regression |
| Cloudflare production bug | `functions/`/`workers/` + config | current Cloudflare docs | none by default | focused server -> production-shaped flow |
| Supabase backend bug | migration/RPC/server/client boundary | current Supabase docs | DDIA when consistency-related | DB/integration -> failure paths |

---

# Appendix B — Book router

```text
TypeScript/API type issue
  -> Effective TypeScript

Concurrency / idempotency / consistency / event ordering
  -> Designing Data-Intensive Applications

Testing / ownership / maintainability / refactor discipline
  -> Software Engineering at Google

Trading-analysis behavior
  -> TrendSpider first-party material + Ptkt code/tests
  -> NOT an engineering book

Provider/framework behavior
  -> current official provider/framework docs
  -> NOT a book unless design reasoning is still needed
```

---

# Appendix C — Default pre-edit checklist

Before editing, answer internally:

```text
What exactly is wrong?
What proves it?
What is the first layer where expected and observed behavior diverge?
Which module owns that divergence?
What does current TrendSpider first-party material say about this exact feature?
Is the TrendSpider behavior documented, observable, or only inferred?
Do I need a book section? Which one exactly?
Do I need current provider/framework docs?
What is the smallest correct owner-level change?
Which invariant could this patch break?
What focused test proves the fix?
What broader verification is actually warranted?
```

If the answer to “Do I need a book section?” is no, do not open a book just because it exists.

---

# Appendix D — Repository commands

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
