import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AppFooter } from "@/components/Footer/AppFooter";
import { APP_VERSION } from "@/version";
import pkg from "../../../src/frontend/package.json";

describe("AppFooter", () => {
  it("shows the frontend package version", () => {
    render(<AppFooter />);
    expect(screen.getByTestId("app-footer").textContent).toBe(
      `Version ${pkg.version}`,
    );
  });

  it("exposes a semantic version string", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
