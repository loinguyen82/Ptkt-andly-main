export interface HysteresisState { id: string; shownAtBar: number; lastPriority: number; }
export class VisualHysteresis {
  private readonly states = new Map<string, HysteresisState>();
  constructor(private readonly minimumHoldClosedBars = 2, private readonly retentionPriorityDelta = 10) {}
  retain(id: string, currentBar: number, priority: number): boolean { const prior = this.states.get(id); if (!prior) { this.states.set(id, { id, shownAtBar: currentBar, lastPriority: priority }); return true; } const held = currentBar - prior.shownAtBar < this.minimumHoldClosedBars; if (held) return true; const retainedByPriority = priority >= prior.lastPriority - this.retentionPriorityDelta; if (retainedByPriority) { this.states.set(id, { ...prior, lastPriority: priority }); return true; } this.states.delete(id); return false; }
  clear(): void { this.states.clear(); }
}
