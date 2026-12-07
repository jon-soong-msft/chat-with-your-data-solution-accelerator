/**
 * React binding for the office. Follows the latest live assistant
 * message in `ChatContext` and turns each change into office activities
 * for the director (conversations loaded from history are never
 * replayed), runs the ambient office alongside it (passing on the
 * director's cues, so a web search sends the cat to the laptop),
 * advances both on animation frames, and publishes the combined
 * `SceneState` whenever what is drawn changes. A timer keeps the office
 * moving when frames stall in a visible window; a hidden tab pauses it.
 * Honours `prefers-reduced-motion`, and throttles the narration exposed
 * for screen readers so a quick run of beats is not read out line by
 * line.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageRole } from "@/models/chat";
import type { ChatMessage } from "@/models/chat";
import { OfficeActivity } from "@/models/office";
import type { ActorId, SceneState } from "@/models/office";
import { useChat } from "@/pages/chat/ChatContext";
import { diffTurn, snapshotFromMessage } from "./officeActivities";
import type { TurnCursor } from "./officeActivities";
import { advanceAmbient, applyAmbientCues, composeScene, createAmbient, pokeAmbient } from "./officeAmbient";
import type { AmbientState } from "./officeAmbient";
import {
  advanceDirector,
  createDirector,
  directorScene,
  enqueueActivities,
} from "./officeDirector";
import type { AdvanceOptions, DirectorState } from "./officeDirector";

/** Minimum gap between narration updates, in ms. */
export const NARRATION_THROTTLE_MS = 1500;

/** Frame gap after which the timer drives the office instead. */
const STALL_MS = 250;
const WATCHDOG_MS = 50;
/** Longest step fed to the director, so a long pause never jumps ahead. */
const MAX_FRAME_MS = 64;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export interface OfficeDirectorOptions {
  /** Let the assistant run small routines between turns (default true). */
  readonly idleRoutines?: boolean;
  /** Bring the colleagues and the cat to life (default true). */
  readonly ambient?: boolean;
}

export interface OfficeDirector {
  readonly scene: SceneState;
  /** Latest narration for an aria-live region, updated at most once per throttle window. */
  readonly narration: string;
  readonly reducedMotion: boolean;
  /** Ask the assistant to say hello; mid-turn it says it is busy instead. */
  readonly greet: () => void;
  /** React to a click on a colleague (a wave) or the cat (a purr). */
  readonly poke: (id: ActorId) => void;
}

/** The latest assistant message if it streamed in this session, else `null`. */
export function latestLiveAssistant(messages: readonly ChatMessage[]): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === MessageRole.Assistant) {
      return message.requestStartedAt !== undefined ? message : null;
    }
  }
  return null;
}

/** Change-detection key for a scene, rounded so float noise is ignored. */
function sceneSignature(scene: SceneState): string {
  return JSON.stringify(scene, (_key, value: unknown) =>
    typeof value === "number" ? Math.round(value * 100) / 100 : value,
  );
}

function reducedMotionQuery(): MediaQueryList | null {
  const matchMedia = (window as Partial<Window>).matchMedia;
  return matchMedia === undefined ? null : matchMedia.call(window, REDUCED_MOTION_QUERY);
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => reducedMotionQuery()?.matches ?? false);
  useEffect(() => {
    const query = reducedMotionQuery();
    if (query === null) return undefined;
    const onChange = (): void => {
      setReduced(query.matches);
    };
    query.addEventListener("change", onChange);
    return () => {
      query.removeEventListener("change", onChange);
    };
  }, []);
  return reduced;
}

export function useOfficeDirector(options: OfficeDirectorOptions = {}): OfficeDirector {
  const idleRoutines = options.idleRoutines ?? true;
  const ambientOn = options.ambient ?? true;
  const { state: chat } = useChat();
  const reducedMotion = useReducedMotion();

  const directorRef = useRef<DirectorState>(createDirector());
  const ambientRef = useRef<AmbientState>(createAmbient());
  const cueSeenRef = useRef(0);
  const cursorRef = useRef<TurnCursor | null>(null);
  const settingsRef = useRef<AdvanceOptions>({ reducedMotion, idleRoutines });
  const ambientOnRef = useRef(ambientOn);
  const signatureRef = useRef<string | null>(null);
  const [scene, setScene] = useState<SceneState>(() =>
    ambientOn ? composeScene(directorRef.current, ambientRef.current) : directorScene(directorRef.current),
  );

  useEffect(() => {
    settingsRef.current = { reducedMotion, idleRoutines };
    ambientOnRef.current = ambientOn;
  }, [reducedMotion, idleRoutines, ambientOn]);

  const publish = useCallback((): void => {
    const next = ambientOnRef.current
      ? composeScene(directorRef.current, ambientRef.current)
      : directorScene(directorRef.current);
    const signature = sceneSignature(next);
    if (signature !== signatureRef.current) {
      signatureRef.current = signature;
      setScene(next);
    }
  }, []);

  const live = latestLiveAssistant(chat.messages);
  useEffect(() => {
    if (live === null) return;
    const diff = diffTurn(cursorRef.current, snapshotFromMessage(live));
    cursorRef.current = diff.cursor;
    if (diff.activities.length > 0) {
      directorRef.current = enqueueActivities(directorRef.current, diff.activities);
      publish();
    }
  }, [live, publish]);

  useEffect(() => {
    let last = Date.now();
    let lastFrame = last;
    let frame: number | null = null;
    let disposed = false;
    const requestFrame = (window as Partial<Window>).requestAnimationFrame;

    const tick = (): void => {
      const now = Date.now();
      const dt = Math.min(MAX_FRAME_MS, Math.max(0, now - last));
      last = now;
      if (document.visibilityState === "hidden" || dt === 0) return;
      const settings = settingsRef.current;
      const director = advanceDirector(directorRef.current, dt, settings);
      directorRef.current = director;
      if (ambientOnRef.current) {
        const fresh = director.cues.filter((event) => event.id > cueSeenRef.current);
        let ambient = ambientRef.current;
        if (fresh.length > 0) {
          cueSeenRef.current = Math.max(...fresh.map((event) => event.id));
          ambient = applyAmbientCues(ambient, fresh);
        }
        ambientRef.current = advanceAmbient(ambient, dt, {
          turnOpen: director.turnOpen,
          reducedMotion: settings.reducedMotion,
        });
      }
      publish();
    };
    const onFrame = (): void => {
      if (disposed) return;
      lastFrame = Date.now();
      tick();
      frame = requestFrame === undefined ? null : requestFrame.call(window, onFrame);
    };
    if (requestFrame !== undefined) frame = requestFrame.call(window, onFrame);
    const watchdog = window.setInterval(() => {
      if (Date.now() - lastFrame > STALL_MS) tick();
    }, WATCHDOG_MS);

    return () => {
      disposed = true;
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.clearInterval(watchdog);
    };
  }, [publish]);

  const [narration, setNarration] = useState("");
  const announcedAtRef = useRef(0);
  useEffect(() => {
    const text = scene.narration;
    if (text === narration) return undefined;
    const delay = Math.max(0, announcedAtRef.current + NARRATION_THROTTLE_MS - Date.now());
    const timer = window.setTimeout(() => {
      announcedAtRef.current = Date.now();
      setNarration(text);
    }, delay);
    return () => {
      window.clearTimeout(timer);
    };
  }, [scene.narration, narration]);

  const greet = useCallback((): void => {
    directorRef.current = enqueueActivities(directorRef.current, [
      { kind: OfficeActivity.Greet, turnId: null },
    ]);
    publish();
  }, [publish]);

  const poke = useCallback(
    (id: ActorId): void => {
      if (!ambientOnRef.current) return;
      ambientRef.current = pokeAmbient(ambientRef.current, id);
      publish();
    },
    [publish],
  );

  return { scene, narration, reducedMotion, greet, poke };
}
