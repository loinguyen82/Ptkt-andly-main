export interface RendererPresentationHandle { emphasize(): void; dim(): void; reset(): void; }
export interface RendererPresentationBridge { emphasize(objectId: string): boolean; dim(objectId: string): boolean; reset(): void; diagnostics(): readonly string[]; }
export class SafeRendererPresentationBridge implements RendererPresentationBridge {
  private readonly active = new Set<string>();
  private readonly messages: string[] = [];
  constructor(private readonly handles: ReadonlyMap<string, RendererPresentationHandle>) {}
  emphasize(objectId: string): boolean { return this.apply(objectId, "emphasize"); }
  dim(objectId: string): boolean { return this.apply(objectId, "dim"); }
  reset(): void { for (const objectId of this.active) { try { this.handles.get(objectId)?.reset(); } catch (error) { this.report(objectId, "reset", error); } } this.active.clear(); }
  diagnostics(): readonly string[] { return [...this.messages]; }
  private apply(objectId: string, operation: "emphasize" | "dim"): boolean { const handle = this.handles.get(objectId); if (!handle) { this.messages.push(`No renderer handle: ${objectId}`); return false; } try { handle[operation](); this.active.add(objectId); return true; } catch (error) { this.report(objectId, operation, error); return false; } }
  private report(objectId: string, operation: string, error: unknown): void { this.messages.push(`Renderer ${operation} failed: ${objectId}${error instanceof Error && error.message ? ` (${error.message})` : ""}`); }
}
