/**
 * One-at-a-time access to a player's saved state.
 *
 * A raid result is written to an offline defender with load → change → save.
 * If that defender logs in half-way through, their session must not load the
 * old copy and later overwrite the result. Both paths take this lock.
 * (Single process only: several server instances would need a shared lock.)
 */

const tails = new Map<string, Promise<unknown>>();

export function withPlayerLock<T>(playerId: string, task: () => Promise<T>): Promise<T> {
  const previous = tails.get(playerId) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => undefined);
  tails.set(playerId, tail);
  void tail.then(() => {
    if (tails.get(playerId) === tail) tails.delete(playerId);
  });
  return run;
}
