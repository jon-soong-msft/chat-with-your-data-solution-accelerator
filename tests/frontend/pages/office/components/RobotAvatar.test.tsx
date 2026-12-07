/**
 * Vitest checks for `RobotAvatar`: every cast member is drawn in its own
 * look (accessory, emblem, vest colour), the star emblem carries the
 * name tag and the persona's badge (shrunk to fit when long), the
 * assistant's tablet takes the office palette, and all hand props plus
 * the open book are present for CSS to reveal.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Accessory, Emblem, EmployeeId, HeldProp } from "@/models/office";
import { RobotAvatar } from "@/pages/office/components/RobotAvatar";
import { OFFICE_ROSTER, rosterEntry } from "@/pages/office/officeRoster";
import type { EmployeeLook, RosterEntry } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";

function renderRobot(entry: RosterEntry, bookColor = "#123456") {
  return render(
    <svg>
      <RobotAvatar look={entry.look} tag={entry.name.toUpperCase()} bookColor={bookColor} />
    </svg>,
  );
}

/** A look wearing the star emblem, whatever the persona dresses the assistant in. */
const STAR_LOOK: EmployeeLook = { ...rosterEntry(EmployeeId.Assistant).look, accessory: Accessory.Cap, emblem: Emblem.Star };

describe("RobotAvatar", () => {
  it.each(OFFICE_ROSTER.map((entry) => [entry.name, entry] as const))(
    "draws %s with its accessory, emblem and vest colour",
    (_name, entry) => {
      const { container } = renderRobot(entry);
      expect(container.querySelector('[data-avatar="robot"]')).not.toBeNull();
      expect(container.querySelector(`[data-accessory="${entry.look.accessory}"]`)).not.toBeNull();
      expect(container.querySelector(`[data-emblem="${entry.look.emblem}"]`)).not.toBeNull();
      expect(container.querySelector(`path[fill="${entry.look.vest}"]`)).not.toBeNull();
    },
  );

  it("dresses the assistant in the persona's look", () => {
    expect(rosterEntry(EmployeeId.Assistant).look).toEqual(PERSONA.office.assistantLook);
  });

  it.each(Object.values(Accessory))("draws the %s accessory", (accessory) => {
    const { container } = render(
      <svg>
        <RobotAvatar look={{ ...STAR_LOOK, accessory }} tag="TAG" bookColor="#123456" />
      </svg>,
    );
    expect(container.querySelector(`[data-accessory="${accessory}"]`)).not.toBeNull();
  });

  it("pins the name tag and the persona's badge to the star emblem", () => {
    const { container } = render(
      <svg>
        <RobotAvatar look={STAR_LOOK} tag="TAG" bookColor="#123456" />
      </svg>,
    );
    expect(container.querySelector(`[data-accessory="${Accessory.Cap}"]`)).not.toBeNull();
    const texts = Array.from(container.querySelectorAll("text")).map((t) => t.textContent);
    expect(texts).toEqual(["TAG", PERSONA.office.badge]);
  });

  it("shrinks a long name tag to fit the tag", () => {
    const { container } = render(
      <svg>
        <RobotAvatar look={STAR_LOOK} tag="A VERY LONG NAME TAG" bookColor="#123456" />
      </svg>,
    );
    const tag = Array.from(container.querySelectorAll("text")).find((t) => t.textContent === "A VERY LONG NAME TAG");
    expect(Number(tag?.getAttribute("font-size"))).toBeLessThan(2.3);
  });

  it("colours the tablet in the persona's office palette", () => {
    const { container } = renderRobot(rosterEntry(EmployeeId.Assistant));
    const tablet = container.querySelector(`[data-prop="${HeldProp.Tablet}"]`);
    expect(tablet?.querySelector(`rect[fill="${PERSONA.office.palette.primary}"]`)).not.toBeNull();
    expect(tablet?.querySelector(`rect[fill="${PERSONA.office.palette.primaryLight}"]`)).not.toBeNull();
  });

  it("includes every hand prop for CSS to reveal by pose or held item", () => {
    const { container } = renderRobot(rosterEntry(EmployeeId.Assistant));
    const props = Array.from(container.querySelectorAll("[data-prop]")).map((p) => p.getAttribute("data-prop"));
    expect(props).toEqual(
      expect.arrayContaining([
        HeldProp.Tablet,
        HeldProp.Clipboard,
        HeldProp.Folder,
        HeldProp.Scroll,
        "pen",
        "cup",
        "magnifier",
        "stamp",
      ]),
    );
  });

  it("colours the open book with the shelf's book colour", () => {
    const { getByTestId } = renderRobot(rosterEntry(EmployeeId.Assistant), "#7b2d3b");
    expect(getByTestId("open-book").querySelector('path[fill="#7b2d3b"]')).not.toBeNull();
  });

  it("draws a front face for front views", () => {
    const { getByTestId } = renderRobot(rosterEntry(EmployeeId.CustomerService));
    expect(getByTestId("robot-face")).toBeInTheDocument();
  });
});
