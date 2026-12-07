/**
 * Plays short-lived overlay effects: new director cues turn into their
 * effects as they arrive (cues fired before the office mounted are not
 * replayed), callers can play extra effects (scenery clicks, petting the
 * cat), and every effect removes itself once it has finished. With
 * reduced motion only the pinned speech bubbles play.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { OverlayEffectKind } from "@/models/office";
import type { CueEvent } from "@/models/office";
import { cueEffects } from "./officeEffects";
import type { EffectSpec, OverlayEffect } from "./officeEffects";

/** Extra time an effect stays mounted after its animation ends. */
const LINGER_MS = 100;

export interface OverlayEffects {
  readonly effects: readonly OverlayEffect[];
  readonly play: (specs: readonly EffectSpec[]) => void;
}

function lastCueId(cues: readonly CueEvent[]): number {
  return cues.reduce((max, cue) => Math.max(max, cue.id), 0);
}

export function useOverlayEffects(cues: readonly CueEvent[], reducedMotion: boolean): OverlayEffects {
  const [effects, setEffects] = useState<readonly OverlayEffect[]>([]);
  const nextIdRef = useRef(1);
  const playedCueRef = useRef(lastCueId(cues));
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const play = useCallback(
    (specs: readonly EffectSpec[]): void => {
      const playable = reducedMotion ? specs.filter((spec) => spec.kind === OverlayEffectKind.Say) : specs;
      if (playable.length === 0) return;
      const added = playable.map((spec): OverlayEffect => ({ ...spec, id: nextIdRef.current++ }));
      setEffects((current) => [...current, ...added]);
      for (const effect of added) {
        const timer = window.setTimeout(() => {
          timersRef.current.delete(timer);
          setEffects((current) => current.filter((candidate) => candidate.id !== effect.id));
        }, effect.delayMs + effect.durationMs + LINGER_MS);
        timersRef.current.add(timer);
      }
    },
    [reducedMotion],
  );

  useEffect(() => {
    const fresh = cues.filter((cue) => cue.id > playedCueRef.current);
    if (fresh.length === 0) return;
    playedCueRef.current = lastCueId(cues);
    play(fresh.flatMap((cue) => cueEffects(cue.cue)));
  }, [cues, play]);

  return { effects, play };
}
