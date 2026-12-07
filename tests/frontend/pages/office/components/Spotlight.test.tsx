/**
 * Vitest checks for `Spotlight`: it is decorative, switches with `on`,
 * follows the character it lights (centred on the body, with the pool
 * of light on the floor under the feet even when raised), and dims the
 * office outside the lit area.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CharacterPose, EmployeeId, Facing } from "@/models/office";
import type { ActorState } from "@/models/office";
import { Spotlight } from "@/pages/office/components/Spotlight";
import { toScreen } from "@/pages/office/iso";

const ASSISTANT: ActorState = {
  id: EmployeeId.Assistant,
  at: { x: 5, y: 6, z: 0 },
  facing: Facing.FrontLeft,
  pose: CharacterPose.Walk,
  seated: false,
};

function renderSpotlight(target: ActorState = ASSISTANT, on = true) {
  return render(
    <svg>
      <Spotlight target={target} on={on} />
    </svg>,
  );
}

describe("Spotlight", () => {
  it("is decorative and switches on and off", () => {
    const { rerender } = renderSpotlight(ASSISTANT, false);
    const layer = screen.getByTestId("office-spotlight");
    expect(layer).toHaveAttribute("aria-hidden", "true");
    expect(layer).toHaveAttribute("data-on", "false");
    rerender(
      <svg>
        <Spotlight target={ASSISTANT} on />
      </svg>,
    );
    expect(layer).toHaveAttribute("data-on", "true");
  });

  it("puts the pool of light at the character's feet", () => {
    renderSpotlight();
    const feet = toScreen(ASSISTANT.at);
    const pool = screen.getByTestId("spotlight-pool");
    expect(Number(pool.getAttribute("cx"))).toBeCloseTo(feet.x);
    expect(Number(pool.getAttribute("cy"))).toBeCloseTo(feet.y);
  });

  it("keeps the pool on the floor while the character climbs", () => {
    renderSpotlight({ ...ASSISTANT, at: { x: 6.68, y: 1.42, z: 1.2 } });
    const floor = toScreen({ x: 6.68, y: 1.42, z: 0 });
    expect(Number(screen.getByTestId("spotlight-pool").getAttribute("cy"))).toBeCloseTo(floor.y);
  });

  it("centres the lit area on the character as it moves", () => {
    const { container, rerender } = renderSpotlight();
    const shade = (): string => container.querySelector("radialGradient#office-spot-shade")?.getAttribute("gradientTransform") ?? "";
    const before = shade();
    expect(before).toContain(`translate(${toScreen(ASSISTANT.at).x.toFixed(2)} `);
    const moved: ActorState = { ...ASSISTANT, at: { x: 8, y: 3, z: 0 } };
    rerender(
      <svg>
        <Spotlight target={moved} on />
      </svg>,
    );
    expect(shade()).not.toBe(before);
    expect(shade()).toContain(`translate(${toScreen(moved.at).x.toFixed(2)} `);
  });

  it("darkens everything outside the lit area", () => {
    const { container } = renderSpotlight();
    const stops = [...container.querySelectorAll("radialGradient#office-spot-shade stop")];
    expect(stops[0]).toHaveAttribute("stop-opacity", "0");
    expect(Number(stops.at(-1)?.getAttribute("stop-opacity"))).toBeGreaterThan(0.5);
    expect(container.querySelector('rect[fill="url(#office-spot-shade)"]')).not.toBeNull();
  });
});
