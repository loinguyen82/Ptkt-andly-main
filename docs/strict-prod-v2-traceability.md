# Strict-prod v2 AC traceability

Source: [`specs/spidertrend-final-four-tab-spec-v2.0.md`](specs/spidertrend-final-four-tab-spec-v2.0.md) §48. Status is updated only after targeted + full verification.

| AC | Code | Automated evidence | Manual evidence | Status |
|---|---|---|---|---|
| AC-01 | `src/contracts/non-invasive-contract.ts`, `src/presentation/*` | `src/integration/acceptance-invariants.test.ts` | Automated: presentation refresh schedules zero core engines | Pass |
| AC-02 | `src/integration/existing-engine-adapters.ts` | existing adapter tests | Static adapter boundary; no core imports/calls | Pass |
| AC-03 | `src/contracts/non-invasive-contract.ts` | `src/integration/acceptance-invariants.test.ts` | Automated scoped invalidation | Pass |
| AC-04 | `src/core/types.ts`, `src/runtime/*` | structure/volume/replay tests | Forming candle excluded; config/data action explicit | Pass |
| AC-05 | `src/runtime/snapshot-registry.ts` | `src/integration/acceptance-invariants.test.ts` | Automated timeframe-key isolation | Pass |
| AC-06 | `src/runtime/snapshot-registry.ts`, `src/integration/mtf-coordinator.ts` | `src/integration/acceptance-invariants.test.ts` | Automated cutoff blocks HTF future snapshot | Pass |
| AC-07 | `src/components/AnalysisTabStrip.tsx` | tab component test | **PASS:** Playwright observed exactly four analysis tabs | Pass |
| AC-08 | `src/runtime/four-tab-snapshot-runtime.ts` | atomic runtime tests | Atomic runtime test; UI switches read same publication | Pass |
| AC-09 | `src/integration/orchestrator-v2.ts` | integration snapshot tests | Explicit coverage/partial state; no fabricated source | Pass |
| AC-10 | `src/integration/target-graph-v2.ts` | target graph tests | Clusters retain engine/snapshot provenance members | Pass |
| AC-11 | `src/calibration/confidence-calibration.ts` | confidence-calibration tests | Gate blocks probability below calibration threshold | Pass |
| AC-12 | `src/integration/scenario-engine-v2.ts` | scenario-engine tests; `src/alerts/confirmed-alert.test.ts`; `src/alerts/use-confirmed-alerts.test.tsx` | **PASS:** two-close confirmation; hook emits one alert per confirmed lifecycle and Playwright rendered the confirmed banner from a seeded lifecycle | Pass |
| AC-13 | `src/presentation/*`, `src/components/CandlestickChart.tsx` | presentation bridge tests | **PASS:** Playwright tab switch retained scenario annotations; no runtime errors | Pass |
| AC-14 | `src/presentation/non-invasive-layer-bridge.ts` | `src/presentation/locked-acceptance.test.ts` | Automated: hidden layer remains hidden | Pass |
| AC-15 | `src/contracts/non-invasive-contract.ts` | presentation boundary tests | **PASS:** Playwright long-press pin persisted `X 📌` across tab switch | Pass |
| AC-16 | `src/presentation/non-invasive-layer-bridge.ts` | `src/presentation/locked-acceptance.test.ts` | Automated: visible object emphasized, no duplicate overlay | Pass |
| AC-17 | `src/presentation/non-invasive-layer-bridge.ts` | `src/presentation/locked-acceptance.test.ts` | Automated: temporary reference never changes layer visibility | Pass |
| AC-18 | `src/presentation/tab-overlay-policy.ts` | presentation tests | **PASS:** Playwright TEXT_ONLY rendered zero annotation buttons | Pass |
| AC-19 | `src/presentation/presentation-settings.ts` | presentation boundary tests | **PASS:** HIGHLIGHT initial mode observed | Pass |
| AC-20 | `src/presentation/annotation-materializer.ts` | presentation boundary tests | **PASS:** Playwright mobile observed 3 labels ≤ cap 5 | Pass |
| AC-21 | `src/presentation/annotation-materializer.ts` | `src/presentation/locked-acceptance.test.ts` | Automated: mobile 2/desktop 3 trendline caps | Pass |
| AC-22 | `src/presentation/tab-overlay-policy.ts` | overlay policy tests | **PASS:** Playwright scenario tab rendered one `⇢` guide | Pass |
| AC-23 | `src/presentation/tab-overlay-policy.ts` | overlay policy tests | **PASS:** Flow tab has no histogram text/operation | Pass |
| AC-24 | `src/components/AutoFibSettingsPanel.tsx` | component/policy tests | **PASS:** Price tab did not auto-enable full Fib ladder | Pass |
| AC-25 | `src/presentation/label-collision.ts` | `src/presentation/locked-acceptance.test.ts` | Automated collision resolution | Pass |
| AC-26 | `src/presentation/visual-hysteresis.ts` | `src/presentation/locked-acceptance.test.ts` | Automated hold-bar hysteresis | Pass |
| AC-27 | `src/presentation/semantic-zoom.ts` | semantic zoom tests | **PASS:** Playwright wheel zoom + pointer pan preserved annotations, no errors | Pass |
| AC-28 | `src/runtime/atomic-snapshot-store.ts` | `src/runtime/atomic-runtime.test.ts` | Stale generation rejected | Pass |
| AC-29 | `src/integration/four-tab-snapshot-v2.ts` | `src/integration/acceptance-invariants.test.ts` | Conflicting cross-tab target rejected | Pass |
| AC-30 | `src/core/fingerprint.ts`, `src/integration/orchestrator-v2.ts` | `src/integration/acceptance-invariants.test.ts` | Equivalent snapshot ID deterministic | Pass |
| AC-31 | `src/replay/*` | `src/replay/locked-acceptance.test.ts` | Closed-only prefix frames | Pass |
| AC-32 | `src/replay/replay-runner.ts` | `src/replay/locked-acceptance.test.ts` | Dual-hit candle is explicitly ambiguous | Pass |
| AC-33 | `package.json` | `npm test && npm run lint && npm run build && npm run test:e2e` | **PASS:** 121 files/680 tests; typecheck, lint, build and browser acceptance pass | Pass |

## Manual matrix

- Live: pair/timeframe switch; four tabs; layer enabled/disabled; style/pin/lock; mobile desktop; zoom/pan; out-of-order MTF update; confirmed alert dedupe.
- Replay: Binance range import; cancellation; closed-only frames; no future access; ambiguous intrabar outcome; calibration gate/report metadata.

## 2026-08-05 browser evidence

Driver: Playwright Chromium. The checks below are committed as `e2e/four-tab-acceptance.spec.ts` and run via `npm run test:e2e` against `desktop` (1280×1400) and `mobile` (Pixel 7) projects. Every run asserts an empty `pageerror` list.

| Spec | AC | Observed |
|---|---|---|
| four analysis tabs switch | AC-07, AC-13 | All four tabs present; `aria-selected` follows the click; annotations retained |
| presentation modes | AC-18, AC-19 | `HIGHLIGHT` is the initial mode; `MINIMAL`/`TEXT_ONLY`/`HIGHLIGHT` switch without auto-toggling layers |
| analysis-source toggle | AC-01 | Disabling Fib removed it from the analysis summary only; layer state stayed independent and the toggle round-trips |
| zoom and pan | AC-27 | Annotation count and the analysis snapshot (`Presentation:`, `MTF:`) are unchanged; only label text re-flows via semantic zoom + collision resolution |
| timeframe switch | AC-05, AC-06 | 4H → 1H moved `aria-pressed`, recomputed MTF coverage, preserved `HIGHLIGHT` |
| confirmed alert | AC-12 | A seeded confirmed lifecycle renders exactly one `role="status"` banner and stays at one across a tab switch |
| walk-forward + cancel | AC-11, AC-31 | `Dừng` aborts an in-flight run and restores the idle control; a completed run reported 533 Binance closed candles / 51 windows / 51 resolved, withheld probability for insufficient samples, and never fell back to live candles |

Latest full run: 22 project cases, 20 passed and 2 expected project-specific skips. Confirmed-alert emission and deduplication are additionally covered headlessly by `src/alerts/use-confirmed-alerts.test.tsx`.


## Outstanding

- `npm audit fix` (semver-compatible only) reduced dev-toolchain advisories from 15 to 4. `package.json` was unchanged — only transitive versions moved (`ws` 8.19.0, `lodash` 4.17.23, `js-yaml` 4.1.1, `form-data` 4.0.5, `flatted` 3.3.3, `brace-expansion` 1.1.12). Full gate and the browser matrix were re-run afterwards with identical bundle output and zero `pageerror`.
- The remaining 4 (`vite`, its nested `esbuild`, `react-router`, `react-router-dom`) require a major bump — `vite@8` — so they are deliberately deferred to a dedicated dependency change. None affect the four-tab code or the production runtime dependencies.
- Rollback for the dependency change: only `package-lock.json` moved, so `npm ci` against the previous lockfile revision restores the prior tree.

## Reproducing

```
npm test        # 121 files / 680 tests
npm run lint
npm run build
npm run test:e2e   # e2e/four-tab-acceptance.spec.ts, desktop + mobile
```


