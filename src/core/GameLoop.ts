/**
 * Fixed-timestep game loop.
 *
 * `fixedUpdate` runs at exactly 1/60 s steps (physics/steering), while
 * `render` runs once per animation frame with interpolation alpha. A large
 * frame delta (tab switch, GC pause) is clamped so the simulation never
 * "teleports" or enters a catch-up spiral.
 */

export interface GameLoopCallbacks {
  /** Deterministic step. Called 0..maxSubSteps times per frame. */
  fixedUpdate: (fixedDelta: number) => void;
  /**
   * Once per animation frame.
   * @param alpha Interpolation factor 0..1 between the last two fixed steps.
   * @param delta Real (clamped) frame time in seconds.
   */
  render: (alpha: number, delta: number) => void;
}

export interface GameLoopOptions {
  /** Fixed physics step in seconds. Default 1/60. */
  fixedDelta?: number;
  /** Largest frame delta the loop will process, in seconds. Default 0.1. */
  maxDelta?: number;
  /** Upper bound on fixed steps per frame. Default 5. */
  maxSubSteps?: number;
}

const DEFAULT_FIXED_DELTA = 1 / 60;
const DEFAULT_MAX_DELTA = 0.1;
const DEFAULT_MAX_SUB_STEPS = 5;

export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  readonly fixedDelta: number;
  readonly maxDelta: number;
  readonly maxSubSteps: number;

  private rafId: number | null = null;
  private running = false;
  private lastTime = 0;
  private accumulator = 0;
  private simulationTime = 0;
  private frameCount = 0;

  constructor(callbacks: GameLoopCallbacks, options: GameLoopOptions = {}) {
    this.callbacks = callbacks;
    this.fixedDelta = positiveOr(options.fixedDelta, DEFAULT_FIXED_DELTA);
    this.maxDelta = positiveOr(options.maxDelta, DEFAULT_MAX_DELTA);
    this.maxSubSteps = Math.max(1, Math.floor(options.maxSubSteps ?? DEFAULT_MAX_SUB_STEPS));
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Total simulated (fixed-step) time in seconds. */
  get elapsed(): number {
    return this.simulationTime;
  }

  /** Rendered frames since the last `start()`. */
  get frames(): number {
    return this.frameCount;
  }

  /** Starts the RAF loop. Idempotent. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = now();
    this.accumulator = 0;
    this.frameCount = 0;
    this.schedule();
  }

  /** Cancels the pending RAF. Idempotent. */
  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelFrame(this.rafId);
      this.rafId = null;
    }
    this.accumulator = 0;
  }

  /** Stops the loop and forgets callbacks. */
  dispose(): void {
    this.stop();
  }

  /** Drives one frame manually (used by tests). */
  step(frameDelta: number): void {
    this.tick(now(), Math.max(0, frameDelta));
  }

  private schedule(): void {
    if (!this.running) return;
    this.rafId = requestFrame(this.onFrame);
  }

  private onFrame = (timestamp: number): void => {
    this.rafId = null;
    if (!this.running) return;
    const delta = (timestamp - this.lastTime) / 1000;
    this.lastTime = timestamp;
    this.tick(timestamp, delta);
    this.schedule();
  };

  private tick(_timestamp: number, frameDelta: number): void {
    let delta = frameDelta;
    if (!Number.isFinite(delta) || delta < 0) delta = 0;
    if (delta > this.maxDelta) delta = this.maxDelta;

    this.accumulator += delta;

    let steps = 0;
    while (this.accumulator >= this.fixedDelta && steps < this.maxSubSteps) {
      this.callbacks.fixedUpdate(this.fixedDelta);
      this.simulationTime += this.fixedDelta;
      this.accumulator -= this.fixedDelta;
      steps += 1;
    }

    // Ran out of substeps: drop the backlog instead of spiralling.
    if (steps === this.maxSubSteps && this.accumulator >= this.fixedDelta) {
      this.accumulator = 0;
    }

    const alpha = this.fixedDelta > 0 ? this.accumulator / this.fixedDelta : 0;
    this.callbacks.render(Math.min(1, Math.max(0, alpha)), delta);
    this.frameCount += 1;
  }
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function requestFrame(callback: FrameRequestCallback): number {
  if (typeof requestAnimationFrame !== 'function') {
    // Very old/embedded runtimes: fall back to a coarse timer.
    return setTimeout(() => callback(now()), 16) as unknown as number;
  }
  return requestAnimationFrame(callback);
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame !== 'function') {
    clearTimeout(id);
    return;
  }
  cancelAnimationFrame(id);
}
