/**
 * Disposal contracts.
 *
 * Everything created by the engine (renderer, scene graph, listeners, RAF)
 * must be releasable. `DisposableBag` keeps a labelled, ordered list so tests
 * and debug logs can prove every resource was released exactly once.
 */

export interface Disposable {
  dispose(): void;
}

/** A disposal entry with a human-readable label for logs/tests. */
export interface DisposableEntry {
  label: string;
  dispose: () => void;
}

/**
 * Collects disposables and releases them in reverse registration order
 * (dependencies last-in-first-out, the safe default).
 */
export class DisposableBag implements Disposable {
  private readonly entries: DisposableEntry[] = [];
  private disposed = false;

  /** Registers an object implementing `dispose()`. Returns the object. */
  add<T extends Disposable>(item: T, label = item.constructor?.name ?? 'disposable'): T {
    this.addFn(() => item.dispose(), label);
    return item;
  }

  /** Registers a plain cleanup function. Returns it unchanged. */
  addFn(fn: () => void, label = 'callback'): () => void {
    this.entries.push({ label, dispose: fn });
    return fn;
  }

  /** Number of pending entries. */
  get size(): number {
    return this.entries.length;
  }

  /** Labels in registration order (debug aid). */
  get labels(): readonly string[] {
    return this.entries.map((entry) => entry.label);
  }

  /** Disposes everything in reverse order; returns the labels it released. */
  dispose(): string[] {
    if (this.disposed) return [];
    this.disposed = true;
    const released: string[] = [];
    while (this.entries.length > 0) {
      const entry = this.entries.pop();
      if (!entry) break;
      try {
        entry.dispose();
        released.push(entry.label);
      } catch (error) {
        console.warn(`[dispose] "${entry.label}" failed`, error);
        released.push(`${entry.label}(failed)`);
      }
    }
    return released;
  }
}

/** Disposes any number of items, ignoring `null`/`undefined`. */
export function disposeAll(...items: Array<Disposable | null | undefined>): void {
  for (const item of items) {
    try {
      item?.dispose();
    } catch (error) {
      console.warn('[dispose] item failed', error);
    }
  }
}
