/**
 * One office character on the isometric floor. Places the robot (or the
 * cat) at the actor's tile position, mirrors it to face left, and
 * exposes pose, facing, seating and the held prop as data attributes
 * that `Cast.module.css` animates. Every character is a keyboard
 * focusable button labelled with who it is; Enter or Space activates it
 * like a click. Re-renders only when what it shows changes, so the
 * office stays cheap while one character walks.
 */
import { memo } from "react";
import type { JSX, KeyboardEvent } from "react";
import { CharacterPose } from "@/models/office";
import type { ActorId, ActorState } from "@/models/office";
import { isBackFacing, isLeftFacing, toScreen } from "@/pages/office/iso";
import type { EmployeeLook } from "@/pages/office/officeRoster";
import { CatAvatar } from "./CatAvatar";
import { RobotAvatar } from "./RobotAvatar";
import styles from "./Cast.module.css";

/** Poses in which an employee carries their usual item. */
const HOLD_POSES: ReadonlySet<CharacterPose> = new Set<CharacterPose>([
  CharacterPose.Idle,
  CharacterPose.Sit,
  CharacterPose.Walk,
]);

export interface CharacterProps {
  readonly actor: ActorState;
  readonly label: string;
  /** The employee's look, or `null` to draw the office cat. */
  readonly look: EmployeeLook | null;
  /** Name-tag text for employees wearing the star emblem. */
  readonly tag: string;
  /** Cover colour of the book shown while reading. */
  readonly bookColor: string;
  /** Pulse the focus ring to invite a click. */
  readonly beckon: boolean;
  readonly onActivate: (id: ActorId) => void;
}

function CharacterView({ actor, label, look, tag, bookColor, beckon, onActivate }: CharacterProps): JSX.Element {
  const feet = toScreen(actor.at);
  const heldProp = look?.heldProp ?? null;
  const holding = heldProp !== null && HOLD_POSES.has(actor.pose);
  // The cat is drawn facing left and the robots facing right.
  const mirrored = look === null ? !isLeftFacing(actor.facing) : isLeftFacing(actor.facing);
  const activate = (): void => {
    onActivate(actor.id);
  };
  const onKeyDown = (event: KeyboardEvent<SVGGElement>): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    activate();
  };
  return (
    <g
      className={styles.actor}
      transform={`translate(${feet.x.toFixed(2)} ${feet.y.toFixed(2)})`}
      role="button"
      tabIndex={0}
      aria-label={label}
      data-actor={actor.id}
      data-pose={actor.pose}
      data-facing={actor.facing}
      data-back={isBackFacing(actor.facing) ? "true" : "false"}
      data-seated={actor.seated ? "true" : "false"}
      data-beckon={beckon ? "true" : "false"}
      data-hold={holding ? heldProp : undefined}
      onClick={activate}
      onKeyDown={onKeyDown}
    >
      <g transform={mirrored ? "scale(-1 1)" : undefined}>
        {look === null ? <CatAvatar /> : <RobotAvatar look={look} tag={tag} bookColor={bookColor} />}
      </g>
    </g>
  );
}

function sameActor(a: ActorState, b: ActorState): boolean {
  return (
    a.id === b.id &&
    a.at.x === b.at.x &&
    a.at.y === b.at.y &&
    a.at.z === b.at.z &&
    a.facing === b.facing &&
    a.pose === b.pose &&
    a.seated === b.seated
  );
}

function sameProps(prev: CharacterProps, next: CharacterProps): boolean {
  return (
    sameActor(prev.actor, next.actor) &&
    prev.label === next.label &&
    prev.look === next.look &&
    prev.tag === next.tag &&
    prev.bookColor === next.bookColor &&
    prev.beckon === next.beckon &&
    prev.onActivate === next.onActivate
  );
}

export const Character = memo(CharacterView, sameProps);
