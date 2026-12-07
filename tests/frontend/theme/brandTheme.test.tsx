import { describe, expect, it } from "vitest";
import { PERSONA } from "@/persona/persona";
import {
  brandDarkTheme,
  brandLightTheme,
  brandVariants,
  createBrandThemes,
} from "@/theme/brandTheme";

function relativeLuminance(hex: string): number {
  const channel = (offset: number): number => {
    const v = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrastWithWhite(hex: string): number {
  return 1.05 / (relativeLuminance(hex) + 0.05);
}

describe("brandTheme", () => {
  it("uses the persona's brand ramp", () => {
    expect(brandVariants).toEqual(PERSONA.branding.brandColors);
  });

  it("defines all 16 brand ramp stops", () => {
    const stops = Object.keys(brandVariants).map(Number).sort((a, b) => a - b);
    expect(stops).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160,
    ]);
  });

  it("drives the light theme's primary brand background from the ramp", () => {
    expect(brandLightTheme.colorBrandBackground).toBe(brandVariants[80]);
  });

  it("keeps white text on the light primary background at WCAG AA (4.5:1)", () => {
    expect(
      contrastWithWhite(brandLightTheme.colorBrandBackground),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("uses the lighter brand stops for foregrounds in the dark theme", () => {
    expect(brandDarkTheme.colorBrandForeground1).toBe(brandVariants[110]);
    expect(brandDarkTheme.colorBrandForeground2).toBe(brandVariants[120]);
    expect(brandDarkTheme.colorBrandForegroundLink).toBe(brandVariants[110]);
  });

  it("builds themes from any brand ramp", () => {
    const ramp = { ...brandVariants, 80: "#123456", 110: "#abcdef" };
    const themes = createBrandThemes(ramp);
    expect(themes.light.colorBrandBackground).toBe("#123456");
    expect(themes.dark.colorBrandForeground1).toBe("#abcdef");
  });
});
