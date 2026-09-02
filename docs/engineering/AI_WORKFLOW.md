# PTKT AI Coding Workflow

Use this workflow for implementation, debugging, audit and refactoring in `Ptkt-andly-main`.

```text
USER TASK
  -> READ APPLICABLE AGENTS.md
  -> DEFINE SCOPE + PRESERVED INVARIANTS
  -> TRACE ACTUAL CODE / DATA FLOW
  -> REPRODUCE / INSPECT TESTS / PROVIDER EVIDENCE
  -> CHECK TRENDSPIDER (when intended TA/product behavior is involved)
  -> CHECK CURRENT OFFICIAL EXTERNAL DOCS (when versioned contracts matter)
  -> USE RULE_ROUTER -> RELEVANT BIBLE RULES
  -> IF NEEDED: SOURCE_MAP -> BOOK MANIFEST -> BOOK INDEX -> TARGETED SOURCE READ
  -> ROOT CAUSE + OWNER
  -> SMALLEST CORRECT FIX
  -> OWNER TEST / TYPECHECK
  -> RELATED INTEGRATION / BUILD / E2E AS NEEDED
  -> SHORT REPORT
  -> STOP
```

## 1. Establish the task contract

Before editing, identify:

- requested behavior;
- behavior that must remain unchanged;
- affected feature/runtime;
- acceptance condition;
- risk level.

Do not begin with a preferred architecture or a remembered Spidertrend solution.

## 2. Load project context

1. Read all applicable `AGENTS.md` files from root to affected path.
2. Read only the feature/runtime docs that actually apply.
3. Inspect nearby tests before changing implementation.
4. Trace provider -> parser/adapter -> engine -> integration -> API/state -> chart/UI as applicable.

## 3. Establish current behavior

Prefer the cheapest strong evidence:

- deterministic unit/fixture reproduction;
- real Binance/provider sample when provider semantics matter;
- replay of the reported historical case;
- browser reproduction for interaction bugs;
- Supabase/RPC state for persistence bugs;
- build/deployed route evidence for production-only issues.

If a claim depends on data you have not inspected, inspect it before treating the claim as fact.

## 4. Determine intended product behavior

When the feature is intended to follow TrendSpider:

- inspect current first-party TrendSpider material for that feature;
- separate documented behavior from PTKT implementation choices;
- never claim private algorithm equivalence without public evidence;
- do not tune formulas from one screenshot.

Skip TrendSpider research for purely local engineering issues whose intended behavior is already determined by PTKT.

## 5. Check changing external contracts

Use current official documentation when the task depends on:

- Binance endpoint/pagination/time/precision semantics;
- Cloudflare Pages/Functions behavior;
- Supabase/Postgres auth/RPC/concurrency behavior;
- React/Vite/TypeScript runtime/version behavior;
- any other provider API used by the affected path.

Books provide durable principles; current official docs define live contracts.

## 6. Route into the Engineering Bible

Open `docs/engineering/RULE_ROUTER.md` and select the smallest relevant rule set from `ENGINEERING_BIBLE.md`.

Consult deeper book material only when:

- the operational rule is ambiguous for the current decision;
- a risky refactor/concurrency/type design needs deeper reasoning;
- maintaining/auditing the Bible itself.

When a deeper read is necessary, use this exact sequence:

```text
SOURCE_MAP.md
  -> BOOK_SOURCE_MANIFEST.md
  -> book-indexes/<selected-book>.md
  -> exact same-named Markdown file in ChatGPT File Library
  -> exact chapter/item heading
  -> smallest relevant section
```

The manifest owns exact filenames/checksums and source-quality notes. The index owns chapter/item navigation. Do not choose an edition from memory.

File Library retrieval rule:

- search the exact expected Library filename together with the exact chapter/item heading from the repo index;
- prefer that exact file over fuzzy semantic matches from unrelated uploads;
- if the file cannot be retrieved, do **not** claim to have read it;
- use the distilled Bible/current official docs where sufficient, and report the unavailable deeper source when it materially limits the decision.

Do not reread whole books for every TypeScript or engine task.

## 7. State root cause and owner

Before modifying code, be able to state internally:

```text
Observed behavior:
...

Intended behavior:
...

Root cause:
...

Owner:
...

Invariants to preserve:
...

Smallest correct fix:
...
```

## 8. Implement with smallest-change discipline

Decision ladder:

```text
1. correct existing condition/value/math
2. reuse existing function/type
3. patch owner adapter/boundary/state handling
4. adjust configuration when configuration owns the behavior
5. add a small helper for a real repeated invariant
6. add dependency/architecture only when earlier levels cannot safely solve it
```

Do not refactor unrelated UI/engine/provider code during a focused fix.

## 9. Verify near to far

Recommended order:

```text
focused owner test
  -> relevant typecheck
  -> related integration/replay test
  -> npm test when shared engine/application behavior is affected
  -> npm run build for app/build boundaries
  -> npm run test:e2e for browser/user-flow behavior
  -> npm run verify for broad/risky handoff
```

### Engine / technical analysis

Check relevant cases:

- no look-ahead;
- real confirmation timestamps;
- closed/active candle semantics;
- tick/price precision and tolerance;
- source/timeframe provenance;
- reported historical fixture/replay;
- adapter/integration output if consumers are affected.

### Provider / replay

Check:

- pagination/completeness;
- ordering/dedupe;
- empty/malformed/error responses;
- timeout/abort behavior;
- correct venue/source.

### State / concurrency

Check:

- duplicate request;
- stale version;
- concurrent mutation;
- idempotent retry;
- auth boundary;
- rollback/failure state.

### UI / chart

Check:

- initial render;
- update/re-render;
- hide/show or selection cycles where applicable;
- persistence promised by UX;
- engine/API values remain unchanged unless intended.

## 10. Review the diff

Before completion ask:

- Did I touch a file not required by the task?
- Did I change a formula/business behavior accidentally?
- Did I preserve source/time/causality semantics?
- Did I weaken tests just to make CI green?
- Did I add a dependency/abstraction without present need?
- Did I import assumptions from the separate Spidertrend project?
- Can any part of this diff be removed while keeping the fix?
- If I used a deep book source, did I retrieve the exact file/edition from `BOOK_SOURCE_MANIFEST.md` rather than a fuzzy match?

Remove unnecessary changes.

## Completion report

Keep it short:

- Result
- Root cause
- Owner/files changed
- Verification
- Remaining blocker/risk, if any

Stop when the requirement is satisfied and sufficiently verified.
