import { describe, expect, it } from "vitest";
import { strategyScriptHash, type StrategyScript } from "./strategyScript";
import type { ArmedPaperStrategyBot, PaperStrategyBotEvent } from "./paperStrategyBot";
import {
  loadPaperStrategyBotSession,
  savePaperStrategyBotSession,
  updatePaperStrategyBotSession,
  type PaperStrategyBotSession,
} from "./paperStrategyBotSession";

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const script: StrategyScript = {
  version: 1,
  id: "saved-long-v1",
  name: "Saved long",
  mode: "ALL",
  entrySide: "LONG",
  timeframePolicy: "PRIMARY",
  conditions: [{
    id: "direction",
    label: "Bullish scenario",
    fact: "scenario.direction",
    operator: "EQ",
    value: "BULLISH",
    required: true,
  }],
};

function bot(): ArmedPaperStrategyBot {
  const entryScriptHash = strategyScriptHash(script);
  return {
    version: 1,
    id: "paper-strategy-bot:cfg",
    name: "Saved long · Paper",
    symbol: "BTC/USDT",
    apiSymbol: "BTCUSDT",
    timeframe: "4H",
    direction: "LONG",
    entryScript: script,
    entryScriptHash,
    marginMode: "ISOLATED",
    leverage: 5,
    margin: 100,
    armedAtCutoff: 1_000,
    configHash: "cfg",
  };
}

function session(): PaperStrategyBotSession {
  const armed = bot();
  return {
    version: 1,
    bot: armed,
    state: {
      botId: armed.id,
      configHash: armed.configHash,
      lastEvaluatedCutoff: 1_000,
    },
    events: [],
    updatedAt: 1_001,
  };
}

function event(id = "event-1"): PaperStrategyBotEvent {
  const armed = bot();
  return {
    id,
    type: "ENTRY_SIGNAL",
    botId: armed.id,
    configHash: armed.configHash,
    symbol: armed.symbol,
    timeframe: armed.timeframe,
    direction: armed.direction,
    signalCutoff: 2_000,
    evaluationId: "eval",
    factsHash: "facts",
    scriptHash: armed.entryScriptHash,
    snapshotIds: ["snapshot-1"],
  };
}

describe("paper Strategy Bot session", () => {
  it("round-trips a valid armed bot and runtime state", () => {
    const storage = new MemoryStorage();
    const value = session();
    savePaperStrategyBotSession(value, storage);
    expect(loadPaperStrategyBotSession(storage)).toEqual(value);
  });

  it("fails closed when the stored script hash is tampered", () => {
    const storage = new MemoryStorage();
    const value = session();
    savePaperStrategyBotSession(value, storage);
    const raw = JSON.parse(storage.getItem("spidertrade-paper-strategy-bot-session-v1")!);
    raw.bot.entryScriptHash = "tampered";
    storage.setItem("spidertrade-paper-strategy-bot-session-v1", JSON.stringify(raw));
    expect(loadPaperStrategyBotSession(storage)).toBeUndefined();
  });

  it("deduplicates an event id while advancing runtime state", () => {
    const current = session();
    const pending = {
      kind: "ENTRY" as const,
      signalCutoff: 2_000,
      evaluationId: "eval",
      factsHash: "facts",
      scriptHash: current.bot.entryScriptHash,
      snapshotIds: ["snapshot-1"],
    };
    const nextState = {
      ...current.state,
      lastEvaluatedCutoff: 2_000,
      pending,
    };
    const once = updatePaperStrategyBotSession(current, nextState, event(), undefined, 2_001);
    const twice = updatePaperStrategyBotSession(once, nextState, event(), undefined, 2_002);
    expect(twice.events).toHaveLength(1);
    expect(twice.state.pending).toEqual(pending);
    expect(twice.updatedAt).toBe(2_002);
  });
});
