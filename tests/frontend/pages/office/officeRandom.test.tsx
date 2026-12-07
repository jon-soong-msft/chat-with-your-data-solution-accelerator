/**
 * Vitest checks for the office's seeded random numbers: values stay in
 * [0, 1), the same seed repeats the same sequence, and the generator
 * matches stepping `nextRandom` by hand.
 */
import { describe, expect, it } from "vitest";
import { nextRandom, seededRandom } from "@/pages/office/officeRandom";

describe("nextRandom", () => {
  it("returns a value in [0, 1) and a new seed", () => {
    const [value, seed] = nextRandom(1);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
    expect(seed).not.toBe(1);
  });

  it("is deterministic", () => {
    expect(nextRandom(42)).toEqual(nextRandom(42));
  });
});

describe("seededRandom", () => {
  it("repeats the same sequence for the same seed", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
  });

  it("matches stepping nextRandom", () => {
    const generator = seededRandom(9);
    const [v1, s1] = nextRandom(9);
    const [v2] = nextRandom(s1);
    expect([generator(), generator()]).toEqual([v1, v2]);
  });
});
