/**
 * Vitest checks for `OfficeOverlay`: name pills (hidden while their
 * character speaks) named from the persona, the assistant's busy status,
 * bubbles by kind, the shelf note with or without a query, the draft
 * card's lines and source tabs, the join card as a status message,
 * titles that would repeat the name, pills fading while the spotlight is
 * on the assistant, the first-click hint and effects.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BubbleKind, CharacterPose, EmployeeId, OFFICE_CAT_ID, OverlayEffectKind, ShelfId } from "@/models/office";
import type { SceneState } from "@/models/office";
import { OfficeOverlay } from "@/pages/office/components/OfficeOverlay";
import { createDirector, directorScene } from "@/pages/office/officeDirector";
import type { OverlayEffect } from "@/pages/office/officeEffects";
import { PERSONA } from "@/persona/persona";

// Operations gets a title equal to its name, so the rule that hides a
// repeated title is exercised whatever the active persona says.
vi.mock("@/persona/persona", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/persona/persona")>();
  const { office } = actual.PERSONA;
  const ops = office.colleagues.ops;
  return {
    ...actual,
    PERSONA: {
      ...actual.PERSONA,
      office: { ...office, colleagues: { ...office.colleagues, ops: { ...ops, title: ops.name } } },
    },
  };
});

const IDLE: SceneState = directorScene(createDirector());

function renderOverlay(scene: SceneState = IDLE, props: Partial<React.ComponentProps<typeof OfficeOverlay>> = {}) {
  return render(<OfficeOverlay scene={scene} night={false} showHint={false} joinCard={null} effects={[]} {...props} />);
}

function pill(container: HTMLElement, id: string): Element | null {
  return container.querySelector(`[data-pill="${id}"]`);
}

describe("OfficeOverlay", () => {
  it("shows a name pill for every character", () => {
    const { container } = renderOverlay();
    const legal = PERSONA.office.colleagues[EmployeeId.ContractLegal];
    expect(container.querySelectorAll("[data-pill]")).toHaveLength(7);
    expect(pill(container, EmployeeId.ContractLegal)?.textContent).toBe(
      legal.title === legal.name ? legal.name : `${legal.name}${legal.title}`,
    );
    expect(pill(container, EmployeeId.Assistant)).toHaveTextContent(PERSONA.assistant.name);
    expect(pill(container, OFFICE_CAT_ID)).toHaveTextContent(PERSONA.office.mascotName);
  });

  it("marks the assistant available when idle and busy while working", () => {
    const { container, rerender } = renderOverlay();
    expect(pill(container, EmployeeId.Assistant)?.querySelector("[data-status]")).toHaveAttribute("data-status", "available");
    rerender(<OfficeOverlay scene={{ ...IDLE, activity: "think" }} night={false} showHint={false} joinCard={null} effects={[]} />);
    expect(pill(container, EmployeeId.Assistant)?.querySelector("[data-status]")).toHaveAttribute("data-status", "busy");
    expect(pill(container, EmployeeId.HumanResources)?.querySelector("[data-status]")).toHaveAttribute("data-status", "soon");
  });

  it("swaps a speaking character's pill for its bubble", () => {
    const scene: SceneState = {
      ...IDLE,
      bubbles: [{ actorId: EmployeeId.Assistant, kind: BubbleKind.Thought, text: "💭 leave · policy" }],
    };
    const { container } = renderOverlay(scene);
    expect(pill(container, EmployeeId.Assistant)).toBeNull();
    const bubble = container.querySelector(`[data-bubble="${EmployeeId.Assistant}"]`);
    expect(bubble).toHaveTextContent("💭 leave · policy");
    expect(bubble).toHaveAttribute("data-kind", BubbleKind.Thought);
  });

  it("pins the shelf note with the query, or a searching line before it is known", () => {
    const { rerender, container } = renderOverlay({ ...IDLE, searchNote: { shelf: ShelfId.B, query: null } });
    const shelfB = PERSONA.office.shelves[1];
    expect(screen.getByTestId("search-note")).toHaveTextContent(`Shelf ${shelfB.letter} · ${shelfB.fullName}`);
    expect(screen.getByTestId("search-note")).toHaveTextContent("Searching the knowledge base…");
    expect(pill(container, EmployeeId.Assistant)).toBeNull();
    rerender(
      <OfficeOverlay
        scene={{ ...IDLE, searchNote: { shelf: ShelfId.B, query: "travel expense limits" } }}
        night={false}
        showHint={false}
        joinCard={null}
        effects={[]}
      />,
    );
    expect(screen.getByTestId("search-note")).toHaveTextContent("🔎 travel expense limits");
  });

  it("shows the draft card with written lines and numbered source tabs", () => {
    const scene: SceneState = {
      ...IDLE,
      actors: IDLE.actors.map((a) => (a.id === EmployeeId.Assistant ? { ...a, pose: CharacterPose.Write } : a)),
      desk: { books: [ShelfId.A], paperLines: 4, pinnedSources: 3 },
    };
    renderOverlay(scene);
    const card = screen.getByTestId("draft-card");
    expect(card.querySelectorAll('i[data-on="true"]')).toHaveLength(4);
    expect(card).toHaveTextContent("123");
  });

  it("has no draft card while the assistant is not writing", () => {
    renderOverlay();
    expect(screen.queryByTestId("draft-card")).toBeNull();
  });

  it("announces a colleague's joining-soon card", () => {
    const { container } = renderOverlay(IDLE, { joinCard: EmployeeId.ComplianceRisk });
    const compliance = PERSONA.office.colleagues[EmployeeId.ComplianceRisk];
    const card = screen.getByRole("status");
    expect(card.querySelector("strong")?.textContent).toBe(
      compliance.title === compliance.name ? compliance.name : `${compliance.name} · ${compliance.title}`,
    );
    expect(card).toHaveTextContent("Joining soon");
    expect(card).toHaveTextContent(compliance.pitch);
    expect(pill(container, EmployeeId.ComplianceRisk)).toBeNull();
  });

  it("does not repeat a title that matches the name", () => {
    const ops = PERSONA.office.colleagues[EmployeeId.Operations];
    expect(ops.title).toBe(ops.name);
    const { container } = renderOverlay();
    expect(pill(container, EmployeeId.Operations)?.textContent).toBe(ops.name);
    renderOverlay(IDLE, { joinCard: EmployeeId.Operations });
    const card = screen.getByRole("status");
    expect(card.querySelector("strong")?.textContent).toBe(ops.name);
    expect(card).toHaveTextContent(ops.pitch);
  });

  it("fades everyone else's pill while the spotlight is on the assistant", () => {
    const { container, rerender } = renderOverlay();
    expect(container.querySelectorAll('[data-dim="true"]')).toHaveLength(0);
    rerender(<OfficeOverlay scene={{ ...IDLE, activity: "compose" }} night={false} showHint={false} joinCard={null} effects={[]} />);
    expect(pill(container, EmployeeId.Assistant)).toHaveAttribute("data-dim", "false");
    expect(pill(container, EmployeeId.HumanResources)).toHaveAttribute("data-dim", "true");
    expect(pill(container, OFFICE_CAT_ID)).toHaveAttribute("data-dim", "true");
  });

  it("keeps the pills bright while the assistant only greets", () => {
    const { container } = renderOverlay({ ...IDLE, activity: "greet" });
    expect(container.querySelectorAll('[data-dim="true"]')).toHaveLength(0);
  });

  it("shows the first-click hint above the assistant", () => {
    renderOverlay(IDLE, { showHint: true });
    expect(screen.getByTestId("assistant-hint")).toHaveTextContent(`Click ${PERSONA.assistant.name} to chat`);
  });

  it("renders effects with their travel positions", () => {
    const effect: OverlayEffect = {
      id: 1,
      kind: OverlayEffectKind.Fly,
      text: "✉️",
      from: { x: 100, y: 35 },
      to: { x: 40, y: 50 },
      durationMs: 900,
      delayMs: 0,
    };
    const { container } = renderOverlay(IDLE, { effects: [effect] });
    const sprite = container.querySelector<HTMLElement>('[data-effect="fly"]')!;
    expect(sprite).toHaveTextContent("✉️");
    expect(sprite.style.getPropertyValue("--x1")).toBe("40.00%");
    expect(sprite.style.getPropertyValue("--duration")).toBe("900ms");
  });

  it("switches to night colours", () => {
    renderOverlay(IDLE, { night: true });
    expect(screen.getByTestId("office-overlay")).toHaveAttribute("data-night", "true");
  });
});
