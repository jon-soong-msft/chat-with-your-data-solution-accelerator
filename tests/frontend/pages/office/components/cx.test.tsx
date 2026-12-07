/**
 * Vitest checks for `cx`, the CSS-module class-name joiner.
 */
import { describe, expect, it } from "vitest";
import { cx } from "@/pages/office/components/cx";

describe("cx", () => {
  it("joins present names with single spaces", () => {
    expect(cx("a", "b", "c")).toBe("a b c");
  });

  it("skips missing, empty and disabled names", () => {
    expect(cx("a", undefined, null, false, "", "b")).toBe("a b");
    expect(cx()).toBe("");
  });
});
