/**
 * Vitest checks for the office overlay effects: each scene cue and each
 * clickable piece of scenery maps to the right effects at the right
 * spots, and petted-cat hearts fan out with staggered starts.
 */
import { describe, expect, it } from "vitest";
import { EasterEgg, OverlayEffectKind, SceneCue } from "@/models/office";
import {
  BIN_ANCHOR,
  CHAT_EDGE,
  DESK_ANCHOR,
  IN_TRAY_ANCHOR,
  tileFramePosition,
} from "@/pages/office/officeAnchors";
import { FLOAT_MS, cueEffects, easterEggEffects, heartEffects } from "@/pages/office/officeEffects";
import { PERSONA } from "@/persona/persona";

describe("cueEffects", () => {
  it("flies the question from the chat edge into the in-tray", () => {
    expect(cueEffects(SceneCue.PlaneToInTray)).toEqual([
      expect.objectContaining({
        kind: OverlayEffectKind.Fly,
        from: CHAT_EDGE,
        to: tileFramePosition(IN_TRAY_ANCHOR),
      }),
    ]);
  });

  it("flies the finished answer from the desk to the chat", () => {
    const [effect] = cueEffects(SceneCue.ScrollToChat);
    expect(effect).toMatchObject({ from: tileFramePosition(DESK_ANCHOR), to: CHAT_EDGE });
  });

  it("drops a rejected draft into the bin", () => {
    const [effect] = cueEffects(SceneCue.PaperToBin);
    expect(effect?.to).toEqual(tileFramePosition(BIN_ANCHOR));
  });

  it("scatters three papers with staggered starts", () => {
    const papers = cueEffects(SceneCue.PapersScatter);
    expect(papers).toHaveLength(3);
    expect(papers.map((paper) => paper.delayMs)).toEqual([0, 80, 160]);
  });

  it("pours a drink with steam and a drop", () => {
    expect(cueEffects(SceneCue.DrinkPour).map((effect) => effect.kind)).toEqual([
      OverlayEffectKind.Float,
      OverlayEffectKind.Fly,
    ]);
  });

  it("leaves the cat's curiosity to the ambient office", () => {
    expect(cueEffects(SceneCue.CatCurious)).toEqual([]);
  });
});

describe("easterEggEffects", () => {
  it("sparkles the circuit tree and the Employee of the Month frame", () => {
    expect(easterEggEffects(EasterEgg.CircuitTree)[0]?.text).toBe("✨");
    expect(easterEggEffects(EasterEgg.EmployeeOfTheMonth)[0]?.text).toContain("🏆");
  });

  it("pours a drink and announces it with the persona's pantry line", () => {
    const effects = easterEggEffects(EasterEgg.PantryMachine);
    expect(effects.at(-1)).toMatchObject({ kind: OverlayEffectKind.Say, text: PERSONA.office.lines.pantryReady });
  });

  it("has no overlay effect for the window or the notice board", () => {
    expect(easterEggEffects(EasterEgg.Window)).toEqual([]);
    expect(easterEggEffects(EasterEgg.NoticeBoard)).toEqual([]);
  });
});

describe("heartEffects", () => {
  it("floats four staggered hearts that fan out", () => {
    const hearts = heartEffects({ x: 50, y: 40 });
    expect(hearts).toHaveLength(4);
    expect(hearts.every((heart) => heart.kind === OverlayEffectKind.Float && heart.durationMs === FLOAT_MS)).toBe(true);
    expect(hearts.map((heart) => heart.delayMs)).toEqual([0, 120, 240, 360]);
    const drifts = hearts.map((heart) => heart.to.x - heart.from.x);
    expect(drifts[0]).toBeLessThan(0);
    expect(drifts[3]).toBeGreaterThan(0);
  });
});
