/**
 * Clock abstraction for testing retry timing.
 *
 * The production implementation delegates to Date.now().
 * Tests can substitute a fake clock to control time without real delays.
 */
export interface Clock {
  now(): number;

  /**
   * Simulate a delay. In production this awaits a real timer.
   * In tests this can advance the fake clock instantly.
   */
  delay(ms: number): Promise<void>;
}

/**
 * Production clock backed by Date.now() and real timers.
 */
export class SystemClock implements Clock {
  public now(): number {
    return Date.now();
  }

  public async delay(ms: number): Promise<void> {
    if (ms <= 0) {
      return;
    }

    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * Test clock that advances deterministically without real delays.
 */
export class FakeClock implements Clock {
  private _now: number;

  public constructor(now: number = 1_000_000) {
    this._now = now;
  }

  public now(): number {
    return this._now;
  }

  public async delay(ms: number): Promise<void> {
    this._now += ms;
  }

  /**
   * Advance the clock by the given number of milliseconds.
   */
  public advance(ms: number): void {
    this._now += ms;
  }

  /**
   * Set the clock to a specific timestamp.
   */
  public setTime(ms: number): void {
    this._now = ms;
  }
}
