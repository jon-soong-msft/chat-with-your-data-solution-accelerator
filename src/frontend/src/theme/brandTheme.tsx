/**
 * Brand theme of the active persona. The persona's 16-stop Fluent v9
 * `BrandVariants` ramp (`branding.brandColors`) is fed through Fluent's
 * `createLightTheme` / `createDarkTheme`, so every `--colorBrand*` token
 * (primary buttons, links, focus rings, selected states, chat bubbles)
 * follows the brand in both light and dark mode.
 *
 * Stop 80 drives `colorBrandBackground` in the light theme, so a persona's
 * stop-80 colour must keep white text at WCAG AA 4.5:1.
 */
import {
  createDarkTheme,
  createLightTheme,
  type BrandVariants,
  type Theme,
} from "@fluentui/react-components";
import { PERSONA } from "@/persona/persona";

export interface BrandThemes {
  readonly light: Theme;
  readonly dark: Theme;
}

/** Light and dark Fluent themes built from a brand ramp. */
export function createBrandThemes(brand: BrandVariants): BrandThemes {
  return {
    light: createLightTheme(brand),
    dark: {
      ...createDarkTheme(brand),
      // Fluent's dark defaults reach for stops 100 and 110 for brand
      // text; pin them one stop lighter so links stay readable on the
      // dark surface whatever the brand hue.
      colorBrandForeground1: brand[110],
      colorBrandForeground2: brand[120],
      colorBrandForegroundLink: brand[110],
    },
  };
}

export const brandVariants: BrandVariants = PERSONA.branding.brandColors;

const themes = createBrandThemes(brandVariants);

export const brandLightTheme: Theme = themes.light;

export const brandDarkTheme: Theme = themes.dark;
