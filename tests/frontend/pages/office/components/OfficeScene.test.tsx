/**
 * Vitest checks for `OfficeScene`: the office renders under the persona's
 * office name with every character as a labelled button, the persona's
 * signage, logo, shelf lettering, desk signs and palette are drawn, the
 * director's props show up in the scenery (pulled book, web query, draft
 * lines and source tabs, books on the desk), the spotlight follows the
 * assistant while it works, the notice board shows the tallies and
 * earned medals, clicks reach the right handlers, and furniture and
 * characters are painted back to front.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  CharacterPose,
  EasterEgg,
  EmployeeId,
  Facing,
  OFFICE_CAT_ID,
  OfficeActivity,
  OfficeBadge,
  ShelfId,
} from "@/models/office";
import type { OfficeStats, SceneState } from "@/models/office";
import type { ColleagueId } from "@/models/persona";
import { OfficeScene } from "@/pages/office/components/OfficeScene";
import { toScreen } from "@/pages/office/iso";
import { createDirector, directorScene } from "@/pages/office/officeDirector";
import { PERSONA } from "@/persona/persona";

const STATS: OfficeStats = {
  day: "today",
  answers: 3,
  books: 5,
  web: 1,
  sources: 7,
  pets: 0,
  met: [],
  badges: [OfficeBadge.FirstQuestion, OfficeBadge.DeepDiver],
  lastTurnId: null,
};

const IDLE_SCENE: SceneState = directorScene(createDirector());

/** Who a character is in its label: the name, then the title unless it repeats the name. */
function who(name: string, title: string): string {
  return title === name ? name : `${name}, ${title}`;
}

function colleagueLabel(id: ColleagueId): string {
  const colleague = PERSONA.office.colleagues[id];
  return `${who(colleague.name, colleague.title)}, joining soon`;
}

const DESK_COLLEAGUES: readonly ColleagueId[] = [
  EmployeeId.HumanResources,
  EmployeeId.Operations,
  EmployeeId.ContractLegal,
  EmployeeId.ComplianceRisk,
];
const ASSISTANT_LABEL = `${who(PERSONA.assistant.name, PERSONA.assistant.title)}, available`;
const CAT_LABEL = `${PERSONA.organization.name} ${PERSONA.office.mascotName}`;

function renderScene(scene: SceneState = IDLE_SCENE, overrides: Partial<React.ComponentProps<typeof OfficeScene>> = {}) {
  const onActorActivate = vi.fn();
  const onEasterEgg = vi.fn();
  const utils = render(
    <OfficeScene
      scene={scene}
      stats={STATS}
      night={false}
      beckonAssistant={false}
      onActorActivate={onActorActivate}
      onEasterEgg={onEasterEgg}
      {...overrides}
    />,
  );
  return { ...utils, onActorActivate, onEasterEgg };
}

function withAssistant(scene: SceneState, patch: Partial<SceneState["actors"][number]>): SceneState {
  return {
    ...scene,
    actors: scene.actors.map((actor) => (actor.id === EmployeeId.Assistant ? { ...actor, ...patch } : actor)),
  };
}

describe("OfficeScene", () => {
  it("renders the persona's office with every character as a labelled button", () => {
    renderScene();
    const office = screen.getByRole("group", { name: PERSONA.office.name });
    expect(office).toHaveAttribute("data-night", "false");
    const names = within(office)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(names).toHaveLength(7);
    expect(names).toEqual(
      expect.arrayContaining([
        ASSISTANT_LABEL,
        colleagueLabel(EmployeeId.HumanResources),
        colleagueLabel(EmployeeId.CustomerService),
        CAT_LABEL,
      ]),
    );
  });

  it("switches to the night office", () => {
    renderScene(IDLE_SCENE, { night: true });
    expect(screen.getByTestId("office-scene")).toHaveAttribute("data-night", "true");
  });

  it("labels the assistant as working while an activity plays", () => {
    renderScene({ ...IDLE_SCENE, activity: OfficeActivity.SearchKnowledge });
    expect(screen.getByRole("button", { name: /working on your question/ })).toBeInTheDocument();
  });

  it("puts the assistant in the spotlight only while it works on a turn", () => {
    const { rerender } = renderScene();
    const spotlight = screen.getByTestId("office-spotlight");
    expect(spotlight).toHaveAttribute("data-on", "false");
    const props = { stats: STATS, night: false, beckonAssistant: false, onActorActivate: vi.fn(), onEasterEgg: vi.fn() };
    rerender(<OfficeScene scene={{ ...IDLE_SCENE, activity: OfficeActivity.SearchKnowledge }} {...props} />);
    expect(spotlight).toHaveAttribute("data-on", "true");
    rerender(<OfficeScene scene={{ ...IDLE_SCENE, activity: OfficeActivity.Greet }} {...props} />);
    expect(spotlight).toHaveAttribute("data-on", "false");
  });

  it("draws the spotlight over the office, following the assistant", () => {
    const at = { x: 6.68, y: 1.42, z: 0 };
    renderScene(withAssistant({ ...IDLE_SCENE, activity: OfficeActivity.SearchKnowledge }, { at, seated: false }));
    const spotlight = screen.getByTestId("office-spotlight");
    expect(screen.getByTestId("office-objects").compareDocumentPosition(spotlight) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(Number(screen.getByTestId("spotlight-pool").getAttribute("cx"))).toBeCloseTo(toScreen(at).x);
  });

  it("names every colleague from the persona", () => {
    renderScene();
    for (const id of DESK_COLLEAGUES) {
      expect(screen.getByRole("button", { name: colleagueLabel(id) })).toHaveAttribute("data-actor", id);
    }
  });

  it("draws the persona's office name, logo, library name and reception sign", () => {
    renderScene();
    expect(screen.getByTestId("office-sign")).toHaveTextContent(PERSONA.office.name);
    expect(screen.getByTestId("office-logo")).toHaveAttribute("href", PERSONA.branding.logo);
    expect(screen.getByTestId("library-sign")).toHaveTextContent(PERSONA.office.libraryName);
    expect(screen.getByTestId("reception-sign")).toHaveTextContent(PERSONA.office.receptionTitle);
    expect(screen.getByTestId("reception-sign")).toHaveTextContent(PERSONA.office.receptionSubtitle);
    expect(screen.getByTestId("reception-logo")).toHaveAttribute("href", PERSONA.branding.logo);
    expect(screen.getByTestId("welcome-mat")).toHaveTextContent(PERSONA.office.receptionTitle.toUpperCase());
  });

  it("letters the shelves and signs the pod desks from the persona", () => {
    const { container } = renderScene();
    const [shelfA, shelfB, shelfC] = PERSONA.office.shelves;
    const shelves = [
      [ShelfId.A, shelfA],
      [ShelfId.B, shelfB],
      [ShelfId.C, shelfC],
    ] as const;
    for (const [id, shelf] of shelves) {
      expect(container.querySelector(`[data-shelf="${id}"]`)).toHaveTextContent(`${shelf.letter}${shelf.label}`);
    }
    for (const id of DESK_COLLEAGUES) {
      expect(container.querySelector(`[data-pod="${id}"]`)?.textContent).toBe(PERSONA.office.colleagues[id].deskLabel);
    }
  });

  it("trims the furniture in the persona's office palette", () => {
    renderScene();
    const desk = screen.getByTestId("assistant-desk");
    expect(desk.querySelector(`polygon[fill="${PERSONA.office.palette.primary}"]`)).not.toBeNull();
    expect(desk.querySelector(`rect[fill="${PERSONA.office.palette.accent}"]`)).not.toBeNull();
  });

  it("pulls the target book on consulted shelves only", () => {
    const { container } = renderScene({ ...IDLE_SCENE, pulledShelves: [ShelfId.B] });
    expect(container.querySelector('[data-shelf="b"]')).toHaveAttribute("data-pulled", "true");
    expect(container.querySelector('[data-shelf="a"]')).toHaveAttribute("data-pulled", "false");
    const pulledBooks = container.querySelectorAll('[data-target="true"][data-pulled="true"]');
    expect(pulledBooks).toHaveLength(1);
  });

  it("types the web query on the monitor and lights the laptop", () => {
    renderScene({ ...IDLE_SCENE, monitor: { query: "learn.microsoft.com leave", showingResults: true } });
    expect(screen.getByTestId("monitor-query")).toHaveTextContent("learn.microsoft.com leave");
    expect(screen.getByTestId("research-monitor")).toHaveAttribute("data-results", "true");
    expect(screen.getByTestId("laptop-screen")).toHaveAttribute("data-on", "true");
  });

  it("leaves the research corner dark when unused", () => {
    renderScene();
    expect(screen.getByTestId("research-monitor")).toHaveAttribute("data-active", "false");
    expect(screen.getByTestId("laptop-screen")).toHaveAttribute("data-on", "false");
  });

  it("shows the draft with written lines, source tabs and the books brought back", () => {
    const scene = withAssistant(
      { ...IDLE_SCENE, desk: { books: [ShelfId.A, ShelfId.C], paperLines: 3, pinnedSources: 2 } },
      { pose: CharacterPose.Write },
    );
    const { container } = renderScene(scene);
    const paper = screen.getByTestId("desk-paper");
    expect(paper).toHaveAttribute("data-on", "true");
    expect(paper.querySelectorAll('[data-on="true"]')).toHaveLength(3 + 2);
    expect(screen.getByTestId("desk-books")).toHaveAttribute("data-count", "2");
    expect(container.querySelector(`[data-actor="${EmployeeId.Assistant}"]`)).toHaveAttribute("data-pose", CharacterPose.Write);
  });

  it("hides the draft while the assistant is not writing", () => {
    renderScene();
    expect(screen.getByTestId("desk-paper")).toHaveAttribute("data-on", "false");
  });

  it("pins today's tallies and earned medals on the notice board", () => {
    const { container } = renderScene();
    expect(screen.getByTestId("board-answers")).toHaveTextContent("3");
    expect(screen.getByTestId("board-books")).toHaveTextContent("5");
    expect(screen.getByTestId("board-web")).toHaveTextContent("1");
    expect(screen.getByTestId("board-sources")).toHaveTextContent("7");
    expect(container.querySelector(`[data-badge="${OfficeBadge.DeepDiver}"]`)).toHaveAttribute("data-on", "true");
    expect(container.querySelector(`[data-badge="${OfficeBadge.NightShift}"]`)).toHaveAttribute("data-on", "false");
  });

  it("reports character clicks", () => {
    const { onActorActivate } = renderScene();
    fireEvent.click(screen.getByRole("button", { name: colleagueLabel(EmployeeId.HumanResources) }));
    fireEvent.click(screen.getByRole("button", { name: CAT_LABEL }));
    expect(onActorActivate.mock.calls).toEqual([[EmployeeId.HumanResources], [OFFICE_CAT_ID]]);
  });

  it("reports easter-egg clicks and lights the circuit tree", () => {
    const { onEasterEgg } = renderScene();
    fireEvent.click(screen.getByTestId("circuit-tree"));
    fireEvent.click(screen.getByTestId("pantry-machine"));
    fireEvent.click(screen.getByTestId("employee-of-the-month"));
    fireEvent.click(screen.getByTestId("office-window"));
    fireEvent.click(screen.getByTestId("wall-notice-board"));
    expect(onEasterEgg.mock.calls.map(([egg]) => egg)).toEqual([
      EasterEgg.CircuitTree,
      EasterEgg.PantryMachine,
      EasterEgg.EmployeeOfTheMonth,
      EasterEgg.Window,
      EasterEgg.NoticeBoard,
    ]);
    expect(screen.getByTestId("circuit-tree")).toHaveAttribute("data-lit", "true");
  });

  it("paints a seated assistant behind its desk and a standing one in front of it", () => {
    const desk = (): Element => screen.getByTestId("assistant-desk");
    const assistant = (): Element => screen.getByRole("button", { name: ASSISTANT_LABEL });
    const { unmount } = renderScene();
    expect(assistant().compareDocumentPosition(desk()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();

    renderScene(withAssistant(IDLE_SCENE, { at: { x: 5, y: 6, z: 0 }, facing: Facing.FrontLeft, seated: false }));
    expect(desk().compareDocumentPosition(assistant()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("invites the first click with a pulsing ring on the assistant", () => {
    renderScene(IDLE_SCENE, { beckonAssistant: true });
    expect(screen.getByRole("button", { name: ASSISTANT_LABEL })).toHaveAttribute("data-beckon", "true");
    expect(screen.getByRole("button", { name: colleagueLabel(EmployeeId.HumanResources) })).toHaveAttribute("data-beckon", "false");
  });

  it("paints the cat napping on the sofa on top of the sofa", () => {
    renderScene();
    const cat = screen.getByRole("button", { name: CAT_LABEL });
    expect(cat).toHaveAttribute("data-pose", CharacterPose.Nap);
    expect(screen.getByTestId("sofa").compareDocumentPosition(cat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
