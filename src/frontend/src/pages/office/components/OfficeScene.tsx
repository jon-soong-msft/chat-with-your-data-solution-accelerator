/**
 * The isometric office as one SVG, named after the persona's office.
 * Draws the room and its wall-mounted scenery first, then furniture and
 * characters painted back to front (whoever stands closer to the viewer
 * is drawn on top), then the light layer and the spotlight that follows
 * the assistant while it works. Renders a `SceneState` from the
 * choreography director: static parts never re-render, and each piece
 * of furniture or character redraws only when what it shows changes.
 */
import { Fragment } from "react";
import type { JSX, ReactNode } from "react";
import { EmployeeId, OFFICE_CAT_ID, StationId } from "@/models/office";
import type { ActorId, ActorState, EasterEgg, OfficeStats, SceneState } from "@/models/office";
import { depthKey, sortByDepth, viewBoxAttr } from "@/pages/office/iso";
import { OFFICE_VIEW_BOX } from "@/pages/office/officeAnchors";
import { isDrafting, isSpotlit } from "@/pages/office/officeDirector";
import { PODS, SHELVES, STATIONS } from "@/pages/office/officeLayout";
import { actorLabel, rosterEntry } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";
import { Character } from "./Character";
import { LeftWall } from "./LeftWall";
import {
  AssistantDesk,
  Chair,
  CircuitTree,
  FilingCabinet,
  Plant,
  PodDesk,
  Reception,
  ReceptionReturn,
  SideTable,
  Sofa,
  WasteBin,
} from "./OfficeFurniture";
import { OfficeLibrary } from "./OfficeLibrary";
import { OFFICE_PRIMARY_MID, OfficeDefs, OfficeLight, OfficeShell } from "./OfficeRoom";
import { OfficeWindow } from "./OfficeWindow";
import { Pantry } from "./Pantry";
import { ResearchCorner } from "./ResearchCorner";
import { Spotlight } from "./Spotlight";
import styles from "./OfficeScene.module.css";

interface DepthItem {
  readonly key: string;
  readonly depth: number;
  readonly node: ReactNode;
}

/** Chairs sit just behind whoever uses them. */
const CHAIR_DEPTH_OFFSET = -0.4;
/** A pod desk sorts by its middle, in front of its chair. */
const POD_DEPTH_OFFSET = 1.6;
const ASSISTANT_DESK_DEPTH = 8.4;
/** Keeps the cat in front of a colleague it shares a tile with. */
const CAT_DEPTH_BIAS = 0.02;
/** Lifts a character perched on furniture (the cat on the sofa) above it. */
const PERCHED_DEPTH_BONUS = 0.6;
const PERCHED_Z = 0.2;
const DEFAULT_BOOK_COLOR = "#7b2d3b";

const ASSISTANT_SEAT = STATIONS[StationId.AssistantDesk].at;

const STATIC_FURNITURE: readonly DepthItem[] = [
  {
    key: "assistant-chair",
    depth: ASSISTANT_SEAT.x + ASSISTANT_SEAT.y + CHAIR_DEPTH_OFFSET,
    node: <Chair x={ASSISTANT_SEAT.x} y={ASSISTANT_SEAT.y} color={OFFICE_PRIMARY_MID} />,
  },
  { key: "filing-cabinet", depth: 9.9, node: <FilingCabinet /> },
  { key: "waste-bin", depth: 7.2, node: <WasteBin /> },
  ...PODS.flatMap((pod): DepthItem[] => {
    const seat = STATIONS[rosterEntry(pod.employee).home].at;
    return [
      {
        key: `${pod.employee}-chair`,
        depth: seat.x + seat.y + CHAIR_DEPTH_OFFSET,
        node: <Chair x={seat.x} y={seat.y} color="#6e9aa3" />,
      },
      { key: `${pod.employee}-pod`, depth: pod.x0 + pod.y0 + POD_DEPTH_OFFSET, node: <PodDesk pod={pod} /> },
    ];
  }),
  { key: "reception", depth: 13.05, node: <Reception /> },
  { key: "reception-return", depth: 14.25, node: <ReceptionReturn /> },
  { key: "sofa", depth: 25.0, node: <Sofa /> },
  { key: "side-table", depth: 26.9, node: <SideTable /> },
  { key: "monstera", depth: 12.32 + 0.62, node: <Plant x={12.32} y={0.62} snake={false} /> },
  { key: "snake-plant", depth: 0.62 + 11.5, node: <Plant x={0.62} y={11.5} snake /> },
];

/** Colour of the book the assistant is reading: the shelf it is at, else the last one consulted. */
function readingColor(scene: SceneState): string {
  const shelf = scene.searchNote?.shelf ?? scene.desk.books.at(-1);
  return shelf === undefined ? DEFAULT_BOOK_COLOR : SHELVES[shelf].bookColor;
}

export interface OfficeSceneProps {
  readonly scene: SceneState;
  readonly stats: OfficeStats;
  /** Draw the night office (dark theme). */
  readonly night: boolean;
  /** Pulse the assistant's focus ring to invite the first click. */
  readonly beckonAssistant: boolean;
  readonly onActorActivate: (id: ActorId) => void;
  readonly onEasterEgg: (egg: EasterEgg) => void;
}

export function OfficeScene({
  scene,
  stats,
  night,
  beckonAssistant,
  onActorActivate,
  onEasterEgg,
}: OfficeSceneProps): JSX.Element {
  const working = scene.activity !== null;
  const paperOn = isDrafting(scene);
  const bookColor = readingColor(scene);
  const assistant = scene.actors.find((actor) => actor.id === EmployeeId.Assistant);

  const character = (actor: ActorState): ReactNode => {
    const employee = actor.id === OFFICE_CAT_ID ? null : rosterEntry(actor.id);
    return (
      <Character
        actor={actor}
        label={actorLabel(actor.id, working && actor.id === EmployeeId.Assistant)}
        look={employee?.look ?? null}
        tag={employee?.name.toUpperCase() ?? ""}
        bookColor={bookColor}
        beckon={beckonAssistant && actor.id === EmployeeId.Assistant}
        onActivate={onActorActivate}
      />
    );
  };

  const items: DepthItem[] = [
    ...STATIC_FURNITURE,
    { key: "assistant-desk", depth: ASSISTANT_DESK_DEPTH, node: <AssistantDesk desk={scene.desk} paperOn={paperOn} /> },
    { key: "circuit-tree", depth: ASSISTANT_DESK_DEPTH, node: <CircuitTree onEasterEgg={onEasterEgg} /> },
    ...scene.actors.map((actor) => ({
      key: `actor-${actor.id}`,
      depth:
        depthKey(actor.at) +
        (actor.at.z > PERCHED_Z ? PERCHED_DEPTH_BONUS : 0) +
        (actor.id === OFFICE_CAT_ID ? CAT_DEPTH_BIAS : 0),
      node: character(actor),
    })),
  ];

  return (
    <svg
      className={styles.scene}
      viewBox={viewBoxAttr(OFFICE_VIEW_BOX)}
      preserveAspectRatio="xMidYMid meet"
      role="group"
      aria-label={PERSONA.office.name}
      data-testid="office-scene"
      data-night={night ? "true" : "false"}
    >
      <OfficeDefs />
      <OfficeShell />
      <OfficeLibrary pulledShelves={scene.pulledShelves} />
      <OfficeWindow onEasterEgg={onEasterEgg} />
      <ResearchCorner monitor={scene.monitor} />
      <LeftWall stats={stats} onEasterEgg={onEasterEgg} />
      <Pantry onEasterEgg={onEasterEgg} />
      <g data-testid="office-objects">
        {sortByDepth(items).map((item) => (
          <Fragment key={item.key}>{item.node}</Fragment>
        ))}
      </g>
      <OfficeLight />
      {assistant !== undefined && <Spotlight target={assistant} on={isSpotlit(scene)} />}
    </svg>
  );
}
