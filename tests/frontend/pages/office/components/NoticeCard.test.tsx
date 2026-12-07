/**
 * Vitest checks for `NoticeCard`: today's tallies with readable labels,
 * earned and not-yet-earned badges, and the pulse when `flash` changes.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OfficeBadge } from "@/models/office";
import { NoticeCard } from "@/pages/office/components/NoticeCard";
import { freshStats } from "@/pages/office/officeStats";

const STATS = { ...freshStats("today"), answers: 2, books: 5, web: 1, sources: 6, badges: [OfficeBadge.DeepDiver] };

describe("NoticeCard", () => {
  it("shows today's tallies with readable labels", () => {
    render(<NoticeCard stats={STATS} flash={0} />);
    const card = screen.getByRole("region", { name: "Today at the office" });
    const items = within(card).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("2answers");
    expect(items[1]).toHaveTextContent("5books consulted");
    expect(items[2]).toHaveTextContent("1web searches");
    expect(items[3]).toHaveTextContent("6sources pinned");
  });

  it("marks earned badges and explains the rest", () => {
    render(<NoticeCard stats={STATS} flash={0} />);
    const badges = within(screen.getByRole("list", { name: "Office badges" })).getAllByRole("listitem");
    expect(badges).toHaveLength(Object.values(OfficeBadge).length);
    expect(screen.getByRole("listitem", { name: /Deep diver: Three shelves in one answer \(earned\)/ })).toHaveAttribute(
      "data-earned",
      "true",
    );
    expect(screen.getByRole("listitem", { name: /Night shift.*not earned yet/ })).toHaveAttribute("data-earned", "false");
  });

  it("pulses only after the notice board is clicked", () => {
    const { rerender } = render(<NoticeCard stats={STATS} flash={0} />);
    expect(screen.queryByTestId("notice-flash")).toBeNull();
    rerender(<NoticeCard stats={STATS} flash={1} />);
    expect(screen.getByTestId("notice-flash")).toBeInTheDocument();
  });
});
