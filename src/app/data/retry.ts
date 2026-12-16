/** After this many failures in a row the problem is shown to the person (earlier ones are tried again silently). */
export const REPORT_AFTER = 4;
const FIRST_WAIT = 800;
const LONGEST_WAIT = 30000;

export interface Watch {
  /** Call whenever data arrives: the next failure then starts counting from zero again. */
  ok(): void;
  stop(): void;
}

/**
 * Keeps a live query going. Firestore ends a live query for good when the server refuses it once,
 * for example when the items of a list are asked for a moment before the list itself has reached
 * the server. Without this, that list would stay frozen (no changes from other people) until the
 * app is opened again. Here a refused or broken query is simply started again, a little later
 * each time, for as long as `wanted()` says it is still needed.
 *
 * `start` begins the query and resolves to the function that ends it; it calls the `failed` it is
 * given when the query breaks. `report` gets the message once the query keeps failing.
 */
export function keepWatching(start: (failed: (text: string) => void) => Promise<() => void>, wanted: () => boolean, report: (text: string) => void): Watch {
  let stop: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended = false;
  let failures = 0;

  const begin = () => {
    if (ended || !wanted()) return;
    let broken = false;
    let end: (() => void) | null = null;
    const failed = (text: string) => {
      if (broken || ended) return;
      broken = true;
      end?.();
      stop = null;
      if (!wanted()) return; // the list is gone, or someone else signed in: nothing to keep going
      failures++;
      if (failures === REPORT_AFTER) report(text);
      timer = setTimeout(begin, Math.min(FIRST_WAIT * 2 ** (failures - 1), LONGEST_WAIT));
    };
    start(failed).then(
      (ending) => {
        // Stopped, or already broken, while it was starting: end it right away.
        if (ended || broken) return ending();
        end = stop = ending;
      },
      (error) => failed(error instanceof Error ? error.message : String(error)),
    );
  };
  begin();

  return {
    ok: () => (failures = 0),
    stop: () => {
      ended = true;
      clearTimeout(timer);
      stop?.();
      stop = null;
    },
  };
}

/** Resolves when `work` is done (whether it worked or not), or after `ms` at the latest. */
export function settled(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });
}
