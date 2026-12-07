/**
 * HTML layer over the office scene, positioned in percent of the scene
 * frame so it tracks the SVG at any size: name pills above everyone (a
 * green dot while the assistant is free, amber while it works; the
 * others fade while the spotlight is on it), speech, thought and sign
 * bubbles, the note pinned at the shelf the assistant is searching, the
 * draft card at its desk while it writes, a colleague's "joining soon"
 * card, the hint inviting the first click, and short-lived effects.
 * Everything but the join card is decorative: the characters' labels
 * and the narration carry the same information for assistive tech.
 */
import type { CSSProperties, JSX } from "react";
import { BubbleKind, EmployeeId, EmployeeStatus, OFFICE_CAT_ID, OverlayEffectKind } from "@/models/office";
import type { ActorState, Bubble, SceneState } from "@/models/office";
import { DESK_ANCHOR, framePosition, headAnchor, shelfNoteAnchor, tileFramePosition } from "@/pages/office/officeAnchors";
import type { FramePosition } from "@/pages/office/officeAnchors";
import { MAX_PAPER_LINES, isDrafting, isSpotlit } from "@/pages/office/officeDirector";
import type { OverlayEffect } from "@/pages/office/officeEffects";
import { SHELVES } from "@/pages/office/officeLayout";
import { OFFICE_CAT, rosterEntry, shownTitle } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";
import styles from "./OfficeOverlay.module.css";
import { cx } from "./cx";

const NOTE_QUERY_MAX = 48;

type CssVars = CSSProperties & Record<`--${string}`, string>;

function at(position: FramePosition): CSSProperties {
  return { left: `${position.x.toFixed(2)}%`, top: `${position.y.toFixed(2)}%` };
}

function short(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const BUBBLE_CLASS: Readonly<Record<BubbleKind, string | undefined>> = {
  [BubbleKind.Speech]: styles.speech,
  [BubbleKind.Thought]: styles.thought,
  [BubbleKind.Sign]: styles.sign,
};

const EFFECT_CLASS: Readonly<Record<OverlayEffectKind, string | undefined>> = {
  [OverlayEffectKind.Fly]: styles.fly,
  [OverlayEffectKind.Float]: styles.float,
  [OverlayEffectKind.Say]: styles.say,
};

function NamePill({
  actor,
  working,
  dimmed,
}: {
  readonly actor: ActorState;
  readonly working: boolean;
  /** Fade the pill into the dimmed office while the spotlight is on someone else. */
  readonly dimmed: boolean;
}): JSX.Element {
  const isCat = actor.id === OFFICE_CAT_ID;
  const employee = isCat ? null : rosterEntry(actor.id);
  const title = employee === null ? null : shownTitle(employee);
  const status = isCat
    ? "cat"
    : employee?.status === EmployeeStatus.Available
      ? working
        ? "busy"
        : "available"
      : "soon";
  return (
    <div
      className={styles.pill}
      style={at(framePosition(headAnchor(actor)))}
      data-pill={actor.id}
      data-dim={dimmed ? "true" : "false"}
    >
      <span className={styles.dot} data-status={status} />
      <b>{employee?.name ?? OFFICE_CAT.name}</b>
      {title !== null && <span className={styles.pillTitle}>{title}</span>}
    </div>
  );
}

function SpeechBubble({ bubble, actor }: { readonly bubble: Bubble; readonly actor: ActorState }): JSX.Element {
  return (
    <div
      className={cx(styles.bubble, BUBBLE_CLASS[bubble.kind])}
      style={at(framePosition(headAnchor(actor)))}
      data-bubble={bubble.actorId}
      data-kind={bubble.kind}
    >
      {bubble.text}
    </div>
  );
}

function DraftCard({ lines, tabs }: { readonly lines: number; readonly tabs: number }): JSX.Element {
  return (
    <div className={styles.draft} style={at(tileFramePosition(DESK_ANCHOR))} data-testid="draft-card">
      <div className={styles.draftTitle}>📝 Drafting answer</div>
      <div className={styles.draftLines}>
        {Array.from({ length: MAX_PAPER_LINES }, (_, i) => (
          <i key={i} data-on={i < lines ? "true" : "false"} />
        ))}
      </div>
      {tabs > 0 && (
        <div className={styles.draftTabs}>
          {Array.from({ length: tabs }, (_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function EffectSprite({ effect }: { readonly effect: OverlayEffect }): JSX.Element {
  const style: CssVars = {
    ...at(effect.from),
    "--x0": `${effect.from.x.toFixed(2)}%`,
    "--y0": `${effect.from.y.toFixed(2)}%`,
    "--x1": `${effect.to.x.toFixed(2)}%`,
    "--y1": `${effect.to.y.toFixed(2)}%`,
    "--duration": `${String(effect.durationMs)}ms`,
    "--delay": `${String(effect.delayMs)}ms`,
  };
  return (
    <div className={cx(styles.effect, EFFECT_CLASS[effect.kind])} style={style} data-effect={effect.kind}>
      {effect.text}
    </div>
  );
}

export interface OfficeOverlayProps {
  readonly scene: SceneState;
  readonly night: boolean;
  /** Show the hint inviting a click on the assistant to chat. */
  readonly showHint: boolean;
  /** Colleague whose "joining soon" card is open. */
  readonly joinCard: EmployeeId | null;
  readonly effects: readonly OverlayEffect[];
}

export function OfficeOverlay({ scene, night, showHint, joinCard, effects }: OfficeOverlayProps): JSX.Element {
  const working = scene.activity !== null;
  const spotlit = isSpotlit(scene);
  const speaking = new Set(scene.bubbles.map((bubble) => bubble.actorId));
  const actorById = new Map(scene.actors.map((actor) => [actor.id, actor]));
  const assistant = actorById.get(EmployeeId.Assistant);
  const note = scene.searchNote;
  const colleague = joinCard === null ? null : rosterEntry(joinCard);
  const colleagueTitle = colleague === null ? null : shownTitle(colleague);
  const colleagueActor = joinCard === null ? undefined : actorById.get(joinCard);
  // A pinned shelf note already says what the assistant is doing, right above it.
  const showPill = (actor: ActorState): boolean =>
    !speaking.has(actor.id) && actor.id !== joinCard && !(actor.id === EmployeeId.Assistant && note !== null);
  return (
    <div className={styles.overlay} data-night={night ? "true" : "false"} data-testid="office-overlay">
      <div aria-hidden="true">
        {scene.actors.filter(showPill).map((actor) => (
          <NamePill
            key={actor.id}
            actor={actor}
            working={working && actor.id === EmployeeId.Assistant}
            dimmed={spotlit && actor.id !== EmployeeId.Assistant}
          />
        ))}
        {scene.bubbles.map((bubble) => {
          const actor = actorById.get(bubble.actorId);
          return actor === undefined ? null : <SpeechBubble key={bubble.actorId} bubble={bubble} actor={actor} />;
        })}
        {note !== null && (
          <div className={styles.sticky} style={at(tileFramePosition(shelfNoteAnchor(note.shelf)))} data-testid="search-note">
            <b>
              Shelf {SHELVES[note.shelf].letter} · {SHELVES[note.shelf].fullName}
            </b>
            <span>🔎 {note.query === null ? "Searching the knowledge base…" : short(note.query, NOTE_QUERY_MAX)}</span>
          </div>
        )}
        {isDrafting(scene) && <DraftCard lines={scene.desk.paperLines} tabs={scene.desk.pinnedSources} />}
        {showHint && assistant !== undefined && (
          <div className={styles.hint} style={at(framePosition(headAnchor(assistant)))} data-testid="assistant-hint">
            👆 Click {PERSONA.assistant.name} to chat
          </div>
        )}
        {effects.map((effect) => (
          <EffectSprite key={effect.id} effect={effect} />
        ))}
      </div>
      {colleague !== null && colleagueActor !== undefined && (
        <div
          className={styles.joinCard}
          style={at(framePosition(headAnchor(colleagueActor)))}
          role="status"
          data-testid="join-card"
        >
          <strong>{colleagueTitle === null ? colleague.name : `${colleague.name} · ${colleagueTitle}`}</strong>
          <span className={styles.soon}>Joining soon</span>
          <p>{colleague.pitch}</p>
        </div>
      )}
    </div>
  );
}
