/**
 * Vitest checks for `useOverlayEffects`: new cues play their effects,
 * cues fired before mounting are not replayed, played effects clear
 * themselves, extra effects can be played on demand, and reduced motion
 * keeps only pinned speech bubbles.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayEffectKind, SceneCue } from "@/models/office";
import type { CueEvent } from "@/models/office";
import { FLY_MS } from "@/pages/office/officeEffects";
import type { EffectSpec } from "@/pages/office/officeEffects";
import { useOverlayEffects } from "@/pages/office/useOverlayEffects";

const SAY: EffectSpec = {
  kind: OverlayEffectKind.Say,
  text: "Hi",
  from: { x: 1, y: 1 },
  to: { x: 1, y: 1 },
  durationMs: 500,
  delayMs: 0,
};
const FLOAT: EffectSpec = { ...SAY, kind: OverlayEffectKind.Float, text: "✨" };

function setup(initialCues: readonly CueEvent[] = [], reducedMotion = false) {
  return renderHook(({ cues }) => useOverlayEffects(cues, reducedMotion), {
    initialProps: { cues: initialCues },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useOverlayEffects", () => {
  it("plays new cues and clears them once finished", () => {
    const h = setup();
    h.rerender({ cues: [{ id: 1, cue: SceneCue.PlaneToInTray }] });
    expect(h.result.current.effects).toHaveLength(1);
    expect(h.result.current.effects[0]?.text).toBe("✉️");
    act(() => {
      vi.advanceTimersByTime(FLY_MS + 200);
    });
    expect(h.result.current.effects).toHaveLength(0);
  });

  it("does not replay cues fired before the office mounted", () => {
    const old: CueEvent[] = [{ id: 4, cue: SceneCue.ScrollToChat }];
    const h = setup(old);
    expect(h.result.current.effects).toHaveLength(0);
    h.rerender({ cues: [...old, { id: 5, cue: SceneCue.PaperToBin }] });
    expect(h.result.current.effects.map((effect) => effect.text)).toEqual(["📃"]);
  });

  it("plays extra effects with unique ids", () => {
    const h = setup();
    act(() => {
      h.result.current.play([SAY, FLOAT]);
    });
    const ids = h.result.current.effects.map((effect) => effect.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("keeps only pinned speech bubbles under reduced motion", () => {
    const h = setup([], true);
    act(() => {
      h.result.current.play([SAY, FLOAT]);
    });
    expect(h.result.current.effects.map((effect) => effect.kind)).toEqual([OverlayEffectKind.Say]);
    h.rerender({ cues: [{ id: 1, cue: SceneCue.PlaneToInTray }] });
    expect(h.result.current.effects).toHaveLength(1);
  });
});
