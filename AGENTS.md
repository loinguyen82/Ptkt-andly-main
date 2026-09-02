# AGENTS.md

Mandatory repository entry point for coding agents working on `Ptkt-andly-main`. Read this before making any code change, then follow the project/engineering documents it references.

## 0. Identity — do not mix projects

`Ptkt-andly-main` is **not** the separate Spidertrend project.

Never import Spidertrend master specs, decision registers, runtime assumptions, prompts or remembered engine rules unless the user explicitly asks for that material in the current task.

PTKT uses two external knowledge families:

1. **Current first-party TrendSpider material** for intended technical-analysis/product behavior.
2. **The user's Engineering Bible source set** for implementation-quality and engineering reasoning.

TrendSpider is not an engineering book. Engineering books are not a TrendSpider specification.

---

## 1. Project baseline

- Vite 6 + React 18 + TypeScript trading-analysis dashboard.
- Binance Futures is the current canonical market-data family unless an existing owner module explicitly documents another source.
- Cloudflare Pages is the canonical production target; `functions/` is part of production.
- Netlify configuration is compatibility-only, not the full production target.
- Futures Demo is paper trading. When using the remote backend, server-side logic owns authoritative execution/fill/mark values, state versioning and idempotent commits.
- Analysis correctness outranks cosmetic agreement with a screenshot.
- Do not silently turn the product into live order execution.

Useful commands:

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

`npm run verify` is the broad handoff suite. Use smaller/focused checks first.

---

## 2. Source priority

### 2.1 Desired TA/product behavior

When PTKT is intended to follow TrendSpider:

1. User's current explicit request.
2. Nearest applicable `AGENTS.md`.
3. Current first-party TrendSpider documentation/public behavior for that exact feature.
4. Existing PTKT behavior where TrendSpider does not define the detail or the user explicitly wants current flow preserved.
5. Engineering Bible/books for implementation principles only.

An existing test/implementation can be wrong relative to newly verified TrendSpider behavior. Do not preserve a bug merely because a test encodes it.

### 2.2 Implementation/debugging truth

Use:

1. User's current explicit request.
2. Nearest applicable `AGENTS.md`.
3. Actual code, tests, types, config, schemas/migrations, fixtures, logs and runtime/provider evidence.
4. Existing PTKT feature docs/README that actually apply.
5. Current official external docs for versioned provider/framework/platform contracts.
6. `docs/engineering/ENGINEERING_BIBLE.md` and `RULE_ROUTER.md`.
7. `docs/engineering/SOURCE_MAP.md` and deeper book/reference material when necessary.

Do not invent a missing project spec or substitute remembered context from another project.

---

## 3. TrendSpider is the default TA/product reference

For Trendline, Fibonacci, MTFA, Pivot, Ichimoku, chart interaction or another feature intended to behave like TrendSpider, proactively inspect the relevant current first-party material.

Preferred source:

- https://help.trendspider.com/

Rules:

- Research only the affected feature; do not crawl all TrendSpider material every task.
- Prefer first-party documentation over blogs/generic trading tutorials.
- Distinguish documented behavior, publicly observable behavior and PTKT inference.
- Never claim exact reproduction of a private algorithm that TrendSpider has not published.
- When internals are private, implement the documented/observable contract and keep PTKT's algorithm explicit/testable.
- Do not tune formulas or magic numbers from one screenshot.
- Do not clone unrelated TrendSpider features during a focused fix.

---

## 4. Mandatory workflow before editing

For every coding task:

1. Locate/read all applicable `AGENTS.md` files from root to affected path.
2. Read relevant existing feature/runtime docs.
3. Inspect the actual owner code path and nearby tests.
4. Inspect relevant types/config/schema/adapters/fixtures/runtime boundaries.
5. Reproduce or otherwise prove the behavior when practical.
6. Identify the first layer where expected and observed behavior diverge.
7. For intended TA/product behavior, inspect relevant current TrendSpider first-party material.
8. For versioned external contracts, inspect current official provider/framework/platform docs.
9. Use `docs/engineering/RULE_ROUTER.md` to select the smallest relevant Engineering Bible slice.
10. Read only those relevant rules from `docs/engineering/ENGINEERING_BIBLE.md`; use `SOURCE_MAP.md`/original books only when deeper reasoning is genuinely needed.
11. State important invariants before modifying code.
12. Make the smallest correct change at the owner layer.
13. Add/update focused regression coverage when behavior changes.
14. Verify from near to far.
15. Stop when the requirement is satisfied and sufficiently verified.

Expanded flow: `docs/engineering/AI_WORKFLOW.md`.

Do not begin by editing the first file whose name resembles the symptom.

---

## 5. Root cause and owner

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
  -> provider/backend or Supabase
  -> response/state
  -> UI
```

Examples:

- Wrong raw market values -> fetch/parser/adapter owner.
- Missing/truncated replay evidence -> replay/fetch owner, not chart code.
- Correct engine result but wrong rendered line/label -> chart adapter/UI owner.
- Correct engine levels missing from combined analysis -> integration/composer owner.
- Duplicate confluence strength from one correlated source family -> independence/composer semantics owner.
- Paper-order race/duplicate/stale mutation -> server/RPC/state-version/idempotency owner.

Fix the owner instead of compensating downstream.

---

## 6. Engineering Bible

Canonical PTKT engineering documents:

- `docs/engineering/ENGINEERING_BIBLE.md` — operational rules distilled from the supplied books.
- `docs/engineering/RULE_ROUTER.md` — task category -> relevant rule slice.
- `docs/engineering/SOURCE_MAP.md` — deeper-source/chapter routing.
- `docs/engineering/SOURCES.md` — source list and maintenance policy.
- `docs/engineering/AI_WORKFLOW.md` — full coding workflow.

Source family includes:

- Code Complete, 2nd Edition.
- Refactoring, 2nd Edition.
- Effective TypeScript, 2nd Edition.
- Designing Data-Intensive Applications, 1st Edition.
- Software Engineering at Google (official online edition).
- Current OWASP guidance for security-sensitive details.

Do **not** reread whole books for routine tasks. First know the root-cause category, then route to the relevant Bible rules; open a specific book chapter/item only when those rules are insufficient or when maintaining/auditing the Bible.

Do not add queues, caches, event sourcing, services, abstractions or dependencies merely because a book discusses them.

---

## 7. Technical-analysis invariants

Changes to Trendline, Fibonacci, Pivot, Ichimoku, MTFA, replay, reaction logic or confluence must explicitly preserve relevant invariants.

### Data provenance

- Keep symbol, venue/source, timeframe, timestamps and candle/trade semantics explicit.
- Do not mix Spot and Futures silently.
- Do not substitute another venue because values look similar.
- Preserve tick-size/price precision semantics.
- If an API can paginate/truncate, prove completeness before claiming complete evidence.
- Never return knowingly partial evidence as complete.

### Time and causality

- No look-ahead bias.
- A swing/pivot/anchor requiring future bars exists only from its real confirmation point onward.
- Closed-candle-only logic must not consume the active candle unless the owning contract explicitly allows it.
- Replay/event classification preserves real event order when order matters.
- Preserve cutoff/confirmation timestamps through adapters and snapshots.

### Engine vs presentation

- Do not change formulas/anchors to make one screenshot look better.
- Verify input data and upstream anchor/pivot selection before changing math.
- Preserve separation between engine calculation, chart projection, adapters and confluence scoring.
- A chart bug is not automatically an engine bug; an integration bug is not automatically a formula bug.

### Independence/confluence

- Correlated outputs from one source family must not accidentally count as multiple independent confirmations unless the intended model explicitly says so.
- Do not collapse distinct evidence identities merely because clustering is shared.

### Empirical claims

Keep separate:

- formula correctness;
- implementation correctness;
- reproduction of a historical case;
- statistical performance/trading edge.

A few successful fixtures do not prove a durable edge/probability.

---

## 8. Market-data/provider rules

For Binance/provider work, inspect the actual adapter and current official provider docs. Verify where relevant:

- exact endpoint/parameters;
- pagination/truncation;
- inclusive/exclusive windows;
- ordering/deduplication;
- malformed/empty/error responses;
- timeout/abort behavior;
- symbol/precision metadata;
- no silent cross-source substitution.

Provider docs define the external contract. PTKT code/tests define how this repository currently uses it.

---

## 9. Futures Demo / Supabase invariants

When touching `supabase/`, remote Futures Demo, auth-backed state or persisted analysis snapshots:

- Client code must not choose an authoritative execution/fill/mark price when server/RPC owns it.
- Preserve optimistic `state_version` behavior where used.
- Preserve idempotency for order/cancel/close/tick/reset flows.
- Verify concurrent mutation failure paths, not only happy paths.
- Never expose Supabase service-role/secret keys to browser code or `VITE_*` variables.
- Do not weaken RLS/RPC/server-key boundaries to make a test pass.
- Do not remove local paper-wallet fallback unless explicitly requested.

---

## 10. Cloudflare / API / Sidekick invariants

When touching `functions/`, provider calls, Sidekick or deployment config:

- Cloudflare Pages remains canonical production target.
- Preserve production endpoints under `functions/` unless their contract intentionally changes.
- Keep server secrets out of client-visible variables.
- Use current official docs for Cloudflare/provider/Supabase contracts.
- Preserve explicit request deadlines/timeouts.
- Do not hide provider/backend failure by fabricating successful data.
- A fallback must preserve data semantics, not only availability.
- When deployment identity matters, verify actual artifact/runtime/public behavior rather than trusting one mutable revision marker.

---

## 11. UI / TrendSpider-like UX

For React/chart/UI work:

1. Prove engine/API value correctness first.
2. Inspect relevant TrendSpider first-party UI/help behavior when matching it is part of the requirement.
3. Identify the exact interaction/state contract.
4. Patch presentation/state owner if engine output is already correct.
5. Preserve preferences across hide/show, remount, refresh and adapter updates when UX promises persistence.
6. Never alter engine formulas to solve presentation bugs.
7. Add focused regression coverage for stateful visibility/labels/selection/rendering.
8. Use Playwright when browser interaction is required to prove behavior.
9. Do not refactor unrelated layout during a focused visual fix.
10. Do not copy proprietary TrendSpider assets/branding or claim undocumented internals.

---

## 12. Smallest-change discipline

Prefer, in order:

1. Correct a wrong condition/value/math rule.
2. Reuse an existing function/type.
3. Fix the owner adapter/boundary/state handling.
4. Adjust configuration when configuration owns behavior.
5. Add a small helper only for a real repeated invariant/complexity reduction.
6. Add abstraction/dependency/service only when existing design cannot safely satisfy the requirement.

Do not:

- refactor unrelated modules;
- rename broad APIs during a focused fix;
- add dependencies without need;
- weaken tests merely to get CI green;
- hide backend/data errors;
- change analysis/product behavior incidentally;
- tune magic numbers from one screenshot/history case;
- rewrite an engine when the owner is an adapter/UI layer.

---

## 13. Verification ladder

Verify near to far:

1. Focused owner test(s).
2. Relevant typecheck.
3. Related integration/replay tests.
4. `npm test` when shared analysis/application behavior can be affected.
5. `npm run build` for application/build-boundary changes.
6. `npm run test:e2e` for user-flow/rendering changes.
7. `npm run verify` for broad/risky handoff.

### Engine/replay

Check relevant cases: deterministic regression, causality/confirmation time, no-look-ahead, precision/tolerance, adapter/integration output and real-data fixture/replay when the requirement depends on real market behavior.

### Persistence/concurrency

Check idempotent retry, stale-version conflict, duplicate/concurrent mutation, rollback/failure and authorization boundary.

### UI/chart

Check initial render, update/re-render, hide/show or enable/disable cycles, promised preference persistence, and that engine/API values remain unchanged unless intended.

Do not claim an analysis fix merely because the project compiles.

---

## 14. Regression tests and docs

- Bug fixes should normally leave a focused regression test near the owner when practical.
- Prefer deterministic fixtures; use real Binance-derived fixtures when the bug depends on actual provider behavior/event order.
- Verify a historical fixture before changing production logic to satisfy it.
- Update docs when a public contract, deployment requirement, invariant or operator workflow changes.
- Historical empirical notes must state symbol/source/venue/timeframe/timestamps and what the evidence actually proves.
- Do not convert observations into probability/edge claims without statistical evidence.

---

## 15. Completion and stop condition

Report concisely:

- Result/root cause.
- Owner/files changed.
- Smallest fix.
- Verification performed/result.
- Remaining risk/blocker, if any.

Stop when:

- requested behavior is satisfied;
- root cause is addressed for a defect;
- verified TrendSpider behavior is matched when that is the requirement;
- relevant invariants still hold;
- verification is proportionate to risk and passes;
- no unrelated refactor is required.

If an external dependency could not be verified, say so instead of declaring it fixed.
