/**
 * Mobile browsers start every `AudioContext` suspended until a user gesture.
 * This helper arms a one-shot listener that resumes the context on the first
 * touch/click/key press, and keeps the same context for the whole session.
 */

export type AudioContextFactory = () => AudioContext;

export interface AudioUnlockOptions {
  /** Element/event target to listen on. Defaults to `document`. */
  target?: EventTarget | null;
  /** Events that count as a user gesture. */
  events?: readonly string[];
  /** Context factory (injectable for tests / custom latency hints). */
  contextFactory?: AudioContextFactory;
}

const DEFAULT_EVENTS: readonly string[] = ['pointerdown', 'touchstart', 'keydown'];

/** Reads the live context state without letting TS narrow stale values. */
function readState(context: AudioContext): AudioContextState {
  return context.state;
}

function defaultContextFactory(): AudioContext {
  const scope = globalThis as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Ctor) throw new Error('AudioContext is not supported in this runtime');
  return new Ctor({ latencyHint: 'interactive' });
}

/**
 * Creates/lazily owns an `AudioContext` and resumes it on the first gesture.
 *
 * Usage:
 * ```ts
 * const audio = new AudioUnlock();
 * audio.arm();            // call once at boot
 * audio.context;          // safe; created on demand
 * ```
 */
export class AudioUnlock {
  private readonly target: EventTarget | null;
  private readonly events: readonly string[];
  private readonly factory: AudioContextFactory;
  private readonly boundHandler: EventListener;
  private contextInstance: AudioContext | null = null;
  private armed = false;
  private unlocked = false;

  constructor(options: AudioUnlockOptions = {}) {
    this.target = options.target ?? (typeof document !== 'undefined' ? document : null);
    this.events = options.events ?? DEFAULT_EVENTS;
    this.factory = options.contextFactory ?? defaultContextFactory;
    this.boundHandler = () => {
      void this.unlock();
    };
  }

  /** The live context, or `null` when it could not be created. */
  get context(): AudioContext | null {
    return this.contextInstance;
  }

  /** True after a successful `resume()` (or an already-running context). */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** True while the one-shot gesture listeners are attached. */
  get isArmed(): boolean {
    return this.armed;
  }

  /**
   * Attaches the one-shot gesture listeners. Idempotent; returns a detach fn.
   */
  arm(): () => void {
    if (this.armed || !this.target) return () => this.disarm();
    this.armed = true;
    for (const event of this.events) {
      this.target.addEventListener(event, this.boundHandler, { passive: true });
    }
    return () => this.disarm();
  }

  /** Removes gesture listeners (does not close the context). */
  disarm(): void {
    if (!this.armed || !this.target) return;
    this.armed = false;
    for (const event of this.events) {
      this.target.removeEventListener(event, this.boundHandler);
    }
  }

  /**
   * Resumes the context immediately. Called automatically on the first armed
   * gesture; also safe to call directly from a trusted click handler.
   */
  async unlock(): Promise<boolean> {
    const context = this.ensureContext();
    if (!context) return false;

    if (context.state === 'running') {
      this.unlocked = true;
      this.disarm();
      return true;
    }

    if (context.state !== 'suspended') {
      // 'closed': nothing we can do.
      return false;
    }

    try {
      await context.resume();
      this.unlocked = readState(context) === 'running';
      if (this.unlocked) this.disarm();
      return this.unlocked;
    } catch (error) {
      console.warn('[audio] resume failed', error);
      return false;
    }
  }

  /** Closes the context and releases listeners. */
  async dispose(): Promise<void> {
    this.disarm();
    const context = this.contextInstance;
    this.contextInstance = null;
    this.unlocked = false;
    if (context && context.state !== 'closed') {
      try {
        await context.close();
      } catch (error) {
        console.debug('[audio] close failed', error);
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.contextInstance) return this.contextInstance;
    try {
      this.contextInstance = this.factory();
      return this.contextInstance;
    } catch (error) {
      console.warn('[audio] AudioContext could not be created', error);
      return null;
    }
  }
}

/** Convenience: create + arm in one call (returns the instance). */
export function installAudioUnlock(options: AudioUnlockOptions = {}): AudioUnlock {
  const unlock = new AudioUnlock(options);
  unlock.arm();
  return unlock;
}
