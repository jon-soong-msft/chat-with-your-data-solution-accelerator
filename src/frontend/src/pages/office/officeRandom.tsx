/**
 * Small deterministic random numbers (mulberry32) for the office, so the
 * same seed always lays out the same scenery and replays the same
 * choreography. `nextRandom` is the pure step used inside state
 * machines; `seededRandom` wraps it as a generator for one-off layouts.
 */

/** One step: a value in [0, 1) and the seed to use next. */
export function nextRandom(seed: number): [number, number] {
  const next = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/** Generator of values in [0, 1) starting from `seed`. */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    const [value, next] = nextRandom(state);
    state = next;
    return value;
  };
}
