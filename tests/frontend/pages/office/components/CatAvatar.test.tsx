/**
 * Vitest checks for `CatAvatar`: the office cat with a collar in the
 * persona's primary office colour and the nap "Zz" that CSS shows while
 * it sleeps.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CatAvatar } from "@/pages/office/components/CatAvatar";
import { PERSONA } from "@/persona/persona";

describe("CatAvatar", () => {
  it("draws the cat with a collar in the persona's primary office colour", () => {
    const { container, getByTestId } = render(
      <svg>
        <CatAvatar />
      </svg>,
    );
    expect(container.querySelector('[data-avatar="cat"]')).not.toBeNull();
    expect(getByTestId("cat-collar")).toHaveAttribute("stroke", PERSONA.office.palette.primary);
  });

  it("carries the nap Zz", () => {
    const { getByTestId } = render(
      <svg>
        <CatAvatar />
      </svg>,
    );
    expect(getByTestId("cat-zzz")).toHaveTextContent("zZ");
  });
});
