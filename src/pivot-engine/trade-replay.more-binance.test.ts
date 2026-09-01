import { describe, expect, it } from "vitest";
import { replayPivotLevel } from "./trade-replay";

const XAU_TICK_SIZE = 0.01;
const XAU_FIVE_POINT_MOVE = {
  touchToleranceTicks: 1,
  reclaimTicks: 500,
  failureTicks: 500,
} as const;

describe("pivot trade replay - additional Binance XAUUSDT fixtures", () => {
  it("classifies Woodie S1 as a rejection when +5 occurs before -5", () => {
    const level = 4419.305;
    const result = replayPivotLevel([
      { timeMs: 1_788_249_833_391, price: 4419.45 },
      { timeMs: 1_788_249_833_441, price: 4419.32 },
      { timeMs: 1_788_249_833_441, price: 4419.30 },
      { timeMs: 1_788_249_834_891, price: 4418.40 },
      { timeMs: 1_788_249_935_678, price: 4424.30 },
      { timeMs: 1_788_249_935_679, price: 4424.32 },
    ], level, "support", XAU_TICK_SIZE, XAU_FIVE_POINT_MOVE);

    expect(result.outcome).toBe("rejection");
    expect(result.firstTouchTimeMs).toBe(1_788_249_833_441);
    expect(result.firstTouchPrice).toBe(4419.30);
    expect(result.timeToFailureMs).toBeNull();
    expect(result.timeToReclaimMs).toBe(102_238);
  });

  it("classifies Fibonacci S2 as a rejection when +5 occurs before -5", () => {
    const level = 4398.54842;
    const result = replayPivotLevel([
      { timeMs: 1_788_250_212_423, price: 4398.57 },
      { timeMs: 1_788_250_212_423, price: 4398.55 },
      { timeMs: 1_788_250_359_757, price: 4403.54 },
      { timeMs: 1_788_250_359_758, price: 4403.55 },
    ], level, "support", XAU_TICK_SIZE, XAU_FIVE_POINT_MOVE);

    expect(result.outcome).toBe("rejection");
    expect(result.firstTouchTimeMs).toBe(1_788_250_212_423);
    expect(result.firstTouchPrice).toBe(4398.55);
    expect(result.timeToFailureMs).toBeNull();
    expect(result.timeToReclaimMs).toBe(147_335);
  });

  it("classifies Camarilla S1 as a break and does not count a near miss as touch", () => {
    const level = 4401.50 - (4476.81 - 4401.50) / 12;
    const result = replayPivotLevel([
      { timeMs: 1_788_251_021_949, price: 4395.25 },
      { timeMs: 1_788_251_021_950, price: 4395.23 },
      { timeMs: 1_788_251_022_279, price: 4394.89 },
      { timeMs: 1_788_251_057_575, price: 4390.23 },
      { timeMs: 1_788_251_057_575, price: 4390.22 },
    ], level, "support", XAU_TICK_SIZE, XAU_FIVE_POINT_MOVE);

    expect(result.outcome).toBe("break");
    expect(result.firstTouchTimeMs).toBe(1_788_251_021_950);
    expect(result.firstTouchPrice).toBe(4395.23);
    expect(result.timeToReclaimMs).toBeNull();
    expect(result.timeToFailureMs).toBe(35_625);
  });

  it("classifies Woodie S2 as an independent rejection before the lower shared rail is touched", () => {
    const level = 4372.7475;
    const result = replayPivotLevel([
      { timeMs: 1_788_253_378_645, price: 4372.76 },
      { timeMs: 1_788_253_378_645, price: 4372.75 },
      { timeMs: 1_788_253_378_660, price: 4372.54 },
      { timeMs: 1_788_253_452_844, price: 4377.74 },
      { timeMs: 1_788_253_452_859, price: 4377.75 },
    ], level, "support", XAU_TICK_SIZE, XAU_FIVE_POINT_MOVE);

    expect(result.outcome).toBe("rejection");
    expect(result.firstTouchTimeMs).toBe(1_788_253_378_645);
    expect(result.firstTouchPrice).toBe(4372.75);
    expect(result.timeToFailureMs).toBeNull();
    expect(result.timeToReclaimMs).toBe(74_214);
  });

  it("classifies the shared Classic S2 / Fibonacci S3 rail as a break on its first true touch", () => {
    const level = 4369.78;
    const result = replayPivotLevel([
      { timeMs: 1_788_265_954_588, price: 4369.80 },
      { timeMs: 1_788_265_954_588, price: 4369.77 },
      { timeMs: 1_788_265_954_593, price: 4369.79 },
      { timeMs: 1_788_266_066_966, price: 4369.66 },
      { timeMs: 1_788_266_099_522, price: 4364.79 },
      { timeMs: 1_788_266_099_522, price: 4364.78 },
    ], level, "support", XAU_TICK_SIZE, XAU_FIVE_POINT_MOVE);

    expect(result.outcome).toBe("break");
    expect(result.firstTouchTimeMs).toBe(1_788_265_954_588);
    expect(result.firstTouchPrice).toBe(4369.77);
    expect(result.timeToReclaimMs).toBeNull();
    expect(result.timeToFailureMs).toBe(144_934);
  });
});
