export class AtomicSnapshotStore<T> {
  private generation = 0;
  private value: T | null = null;

  begin(): number { this.generation += 1; return this.generation; }
  publish(generation: number, value: T): boolean {
    if (generation !== this.generation) return false;
    this.value = value;
    return true;
  }
  current(): T | null { return this.value; }
  currentGeneration(): number { return this.generation; }
}
