# Pivot reaction fixtures — Binance USDⓈ-M — 2026-09-01

Deterministic product thresholds:
- BTCUSDT: one reaction leg >= 500 price units
- XAUUSDT: one reaction leg >= 5 price units

All pivot levels are calculated only from the previous completed Binance daily candle. Exact touch timestamps come from Binance USDⓈ-M aggTrades; the touch candle itself is excluded from closed-candle reaction confirmation.

## BTCUSDT — Fibonacci R1 — PASS
Previous completed daily (2026-08-31): H 79228.50, L 77350.70, C 78549.60.
Fibonacci R1 = 79093.5863.
First upward trade-level crossing: 1788241127118 (trade price 79093.60).
500-point resistance reaction target: 78593.5863.
The first later closed 15m candle that reaches the target opens at 1788247800000 and has low 78467.60, so this fixture is PASS.

## XAUUSDT — Classic S2 / Fibonacci S3 — PASS
Previous completed daily (2026-08-31): H 4476.81, L 4401.50, C 4456.96.
Classic S2 = Fibonacci S3 = 4369.78, one physical price rail.
Trade-level crossing occurs at 1788265954588 as the aggTrade burst moves from 4369.80 to 4369.77.
The later closed 1m candle at 1788266820000 reaches 4375.77, a +5.99 reaction, so this fixture is PASS.

## XAUUSDT — DeMark S1 — FAIL
DeMark S1 = 4391.575.
The first downward trade-level crossing is confirmed at 1788251044005 as the aggTrade sequence moves from 4391.58 to 4391.56.
The touch minute is excluded. In the fixture observation window, the highest eligible closed 1m candle reaches only 4393.79, a +2.215 reaction versus the +5 target at 4396.575, so this fixture is FAIL.

These are empirical regression fixtures, not probability estimates and not evidence of a durable trading edge by themselves.
