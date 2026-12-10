import { holdHandsFree } from './handsFree';

/**
 * One playback's claim on the shared recogniser, plus the wait for that playback to end.
 *
 * The bug this exists to stop: a paused <audio> element fires neither 'ended' nor 'error',
 * and a stopped phone voice may never settle its speak() promise. So a playback stopped
 * mid-sentence stayed inside that await forever, its `finally` never ran, and the hands-free
 * hold leaked: the wake word stayed parked until the app restarted. Stopping twice, or a
 * second message replacing the first, made it worse by leaking one hold per interruption.
 *
 * stop() ends the wait and releases the hold, and it is idempotent, so the playback's own
 * `finally` can still call it without dropping someone else's hold.
 */
export class PlaybackHold {
  private release: (() => void) | null = null;
  private endWait: (() => void) | null = null;
  private stopped = false;

  /** Take the hold synchronously, before any audio starts. */
  start(): void {
    if (this.release || this.stopped) return;
    this.release = holdHandsFree('playback');
  }

  /** True once stop() has run: the caller must not start more audio. */
  get isStopped(): boolean {
    return this.stopped;
  }

  /**
   * Await one playback step, but stop waiting the moment stop() is called. Resolves when the
   * step ends or the hold is stopped; rejects only if the step itself fails, so the caller's
   * fallback to the phone voice still works.
   */
  async wait(step: Promise<unknown>): Promise<void> {
    if (this.stopped) return;
    await new Promise<void>((resolve, reject) => {
      const end = () => {
        this.endWait = null;
        resolve();
      };
      this.endWait = end;
      step.then(
        () => {
          if (this.endWait === end) this.endWait = null;
          resolve();
        },
        (err) => {
          if (this.endWait === end) this.endWait = null;
          reject(err);
        }
      );
    });
  }

  /** End any pending wait and release the hold. Safe to call more than once. */
  stop(): void {
    this.stopped = true;
    const end = this.endWait;
    this.endWait = null;
    end?.();
    const release = this.release;
    this.release = null;
    release?.();
  }
}
