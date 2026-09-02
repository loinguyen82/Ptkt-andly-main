# PTKT Engineering Bible

This is the operational engineering rulebook for `Ptkt-andly-main`. It distills the user's engineering books into rules that can be applied while debugging, implementing, reviewing and refactoring this repository.

It is **not** a TrendSpider specification. TrendSpider defines desired technical-analysis/product behavior where public; the Bible defines how to engineer PTKT safely.

## Source priority

When sources conflict:

1. User's current explicit request.
2. Nearest applicable `AGENTS.md`.
3. Current first-party TrendSpider material for desired technical-analysis/product behavior.
4. Actual PTKT code, tests, types, config, fixtures, runtime evidence and provider data for current implementation facts.
5. Current official provider/framework/platform documentation for changing external contracts.
6. This Engineering Bible.
7. Deeper book/reference material.

Do not use a book principle to override verified TrendSpider behavior or a project-specific invariant.

## Primary sources

- Steve McConnell — *Code Complete, 2nd Edition*.
- Martin Fowler — *Refactoring, 2nd Edition*.
- Dan Vanderkam — *Effective TypeScript, 2nd Edition*.
- Martin Kleppmann — *Designing Data-Intensive Applications, 1st Edition*.
- Titus Winters, Tom Manshreck, Hyrum Wright — *Software Engineering at Google*.
- Current OWASP guidance for security-sensitive implementation details.
- Current official Binance, Cloudflare, Supabase and other provider/platform documentation when relevant.

---

## 1. Core change discipline

### ENG-001 — Solve the actual requirement
Optimize for the requested behavior, not a hypothetical future system.

### ENG-002 — Find the owner
Patch the component that owns the behavior, not a downstream symptom.

### ENG-003 — Root cause before patch
Establish an evidence-backed failure mechanism before changing logic when practical.

### ENG-004 — Smallest correct change
Prefer the smallest change that fixes the actual requirement while preserving unrelated behavior.

### ENG-005 — Stop when done
Once the requested behavior is correct and sufficiently verified, stop.

### ENG-006 — Evidence beats assumption
Prefer code, real provider payloads, fixtures, logs, tests and reproducible cases over memory or visual guesswork.

### ENG-007 — Do not invent architecture
Queues, caches, services, abstractions and dependencies require a present need, not textbook availability.

### ENG-008 — Separate intended from accidental behavior
Existing code/tests can encode bugs. Check product authority and actual evidence before preserving them.

---

## 2. Existing-system understanding

### ENG-011 — Read before writing
Trace the affected data/control flow before editing.

### ENG-012 — Start at the real entry point
Follow provider/browser/server/engine entry points to the behavior owner.

### ENG-013 — Name the invariant
Before changing code, identify what must remain true.

### ENG-014 — Inspect boundaries
Pay special attention where provider data, engine math, adapters, persistence and UI meet.

### ENG-015 — Follow data provenance
For market data preserve source/venue, symbol, timeframe, timestamps, precision and candle/trade semantics through transformations.

### ENG-016 — Do not infer unseen code
Inspect any file/config/schema that materially affects a concrete correctness claim.

### ENG-017 — Verify runtime reality
Do not assume local source, deployed Pages Functions, Supabase state and browser behavior are identical when deployment matters.

---

## 3. TypeScript and contracts

### ENG-029 — Types model real states
Use TypeScript to model real contracts/invariants, not merely silence errors.

### ENG-030 — External data is `unknown` until proved
Provider/API JSON requires runtime validation/narrowing; an interface alone is not proof.

### ENG-031 — Do not lie with casts
`as`, non-null assertions and unsafe interop must not replace missing runtime evidence.

### ENG-032 — Prefer discriminated/exhaustive states
Important finite engine/state-machine variants should fail loudly when a new case is not handled.

### ENG-033 — Keep nullability honest
Do not erase missing/partial states that can occur at runtime.

### ENG-034 — Public types are contracts
Shared engine/API/public DTO changes require producer/consumer impact checks.

### ENG-035 — Contain unsafe typing
If `any` or assertions are unavoidable, isolate them behind a safe typed boundary.

### ENG-036 — Match the actual runtime
Browser, Cloudflare, Node/Deno and provider capabilities must not be mixed in compiler/config assumptions.

---

## 4. Technical-analysis causality and correctness

### ENG-041 — No look-ahead
A pivot/swing/anchor requiring future bars may only exist from its real confirmation time onward.

### ENG-042 — Closed-candle semantics are explicit
Do not consume the active candle when the owning contract says closed candles only.

### ENG-043 — Formula correctness is not trading edge
Separate formula correctness, implementation correctness, historical reproduction and statistical performance claims.

### ENG-044 — Do not tune to screenshots
A screenshot may reveal presentation behavior, not the private algorithm or robust parameter values.

### ENG-045 — Preserve precision semantics
Tick size, price precision and tolerance rules belong to the data/engine contract; do not hide precision errors in formatting.

### ENG-046 — Engine and presentation are different owners
If calculated values are correct but rendering is wrong, patch presentation/adapter code rather than engine formulas.

### ENG-047 — Confluence requires evidence independence
Do not count multiple correlated derivatives of one source as independent confirmations unless the intended model explicitly does so.

### ENG-048 — Replay preserves event order
If outcome depends on order, replay/classification must preserve the real causal order and dedupe semantics.

---

## 5. Provider and market-data boundaries

### ENG-051 — Wire format is a contract
Endpoint, parameters, ordering, pagination, timestamps and error semantics are externally observable behavior.

### ENG-052 — Prove completeness
If an API can paginate, truncate or cap history, never label partial evidence as complete without checking coverage.

### ENG-053 — Fallback preserves semantics
Do not silently switch Spot/Futures/venue/source merely because another source is available or visually similar.

### ENG-054 — Bound requests
Provider fetches need explicit size/time/deadline behavior appropriate to the path.

### ENG-055 — Preserve useful provider failures
Do not fabricate successful market data or analysis when the backend/provider failed.

### ENG-056 — Current official docs beat stale examples
For Binance/Cloudflare/Supabase/provider contracts, check the current official source when correctness depends on versioned behavior.

---

## 6. State, concurrency and persistence

### ENG-058 — Name the source of truth
Know whether authoritative state lives in server/RPC/database/local paper state; derived UI/cache views are not equal authorities.

### ENG-059 — Sequential correctness is not concurrent correctness
For orders, state versions, idempotent mutations and shared state, consider two calls at once.

### ENG-060 — Identify the serialization point
Critical state transitions need one authority deciding winner/order.

### ENG-061 — Duplicate execution must be safe
Use existing idempotency/version/constraint mechanisms when retries or repeated UI actions are possible.

### ENG-062 — Transactions do not solve every anomaly
Verify the actual isolation/version/constraint behavior protecting the invariant.

### ENG-063 — Derived state should reconcile
When snapshots/analytics/derived views can drift, define how authoritative facts recover them.

### ENG-064 — Event streams need ordering/replay/dedupe rules
Delayed or repeated events must not silently create a different intended state.

---

## 7. Error handling and resilience

### ENG-071 — Networks fail partially
A timeout does not prove the remote side did nothing.

### ENG-072 — Retry only retryable failures
Validation/auth/permanent contract errors normally should not be retried.

### ENG-073 — Retries are bounded
Bound attempts and wall-clock budget; avoid retry storms.

### ENG-074 — Retried side effects require idempotency
Never retry an authoritative mutation merely because the client did not see the response.

### ENG-075 — Preserve failure-domain identity
Know whether failure belongs to browser, Pages Function, provider, Supabase, engine, adapter or chart before choosing recovery.

### ENG-076 — Cleanup survives failure
Abort controllers, pending state, reservations/locks and temporary resources must leave coherent state after failure/cancel.

---

## 8. UI and chart engineering

### ENG-081 — Data correctness before cosmetic agreement
Verify engine/API values before altering chart geometry or labels.

### ENG-082 — Stateful UX keeps its contract
Visibility, selection, preferences and mode state should survive remount/update when the UX promises persistence.

### ENG-083 — UI does not hide backend defects
Surface real unavailability/error states instead of inventing data or silently changing semantics.

### ENG-084 — Focus visual fixes narrowly
Do not refactor unrelated layout or engine code during a presentation fix.

---

## 9. Refactoring and performance

### ENG-093 — Refactoring preserves observable behavior
Behavior change and refactoring are different work, even when committed together.

### ENG-094 — Refactor in small verifiable steps
Keep typecheck/tests usable between meaningful transformations.

### ENG-095 — Code smells are prompts, not commands
Refactor only when it reduces present risk/complexity or directly supports the requested work.

### ENG-096 — Encapsulate unstable/shared data before broad moves
If mutable shared state drives coupling, establish a controlled owner before moving behavior around it.

### ENG-097 — Measure before optimizing
Do not add complexity for an unmeasured bottleneck.

### ENG-098 — Readability is the default optimization target
Do not trade clarity for micro-performance without representative evidence.

---

## 10. Testing and review

### ENG-105 — Test behavior that matters
Assert stable contracts/invariants, not incidental wording/DOM/internal implementation unless those are the contract.

### ENG-106 — Test near the owner first
Use the cheapest test that reliably protects the identified failure.

### ENG-107 — Add focused regressions
A bug fix should normally leave a small regression test when practical.

### ENG-108 — Do not weaken tests to preserve wrong behavior
Change expectations only when the intended contract changed or the test was objectively brittle/wrong.

### ENG-109 — Include failure and causality paths
Engine/provider/state code needs relevant malformed/partial/order/duplicate/concurrent cases, not only happy paths.

### ENG-110 — Deterministic tests by default
Control time/randomness/network dependencies when nondeterminism would make the test unreliable.

### ENG-111 — E2E confirms integration
Browser E2E is not the first debugger; diagnose the owning layer first.

### ENG-112 — Small diffs are easier to prove
Keep unrelated cleanup out of focused fixes.

---

## 11. Security and deployment

### ENG-121 — Secrets stay server-side
Never place provider/service-role/private credentials in client-visible variables, source, logs or test output.

### ENG-122 — Authorization is separate from authentication
Protected server/RPC operations must enforce the caller's permission, not merely identity.

### ENG-123 — Deny by default
Ambiguous auth/security configuration must not broaden access.

### ENG-124 — Untrusted URLs/data are capabilities
Validate externally controlled fetch targets/input at the boundary appropriate to the risk.

### ENG-125 — Production identity requires real evidence
When deployment state matters, verify the actual source/artifact/runtime/public path rather than trusting one mutable marker.

### ENG-126 — Production risk determines verification
Use stronger checks for shared state, auth, remote execution and market-data correctness than for isolated copy/style changes.

---

## Definition of Done

A change is done when applicable statements are true:

- requested behavior is satisfied;
- desired product behavior was checked against TrendSpider when relevant;
- actual root cause/owner was addressed or a mitigation is explicitly labeled;
- source/time/causality invariants remain correct;
- diff is no larger than necessary;
- focused tests/typecheck/build/E2E appropriate to risk pass;
- original failure/requested scenario was replayed when practical;
- external versioned assumptions were checked against current official docs;
- no unrelated Spidertrend-project assumptions were imported;
- work stops here unless the user asks for more.
