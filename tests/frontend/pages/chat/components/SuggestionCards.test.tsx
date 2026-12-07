import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SuggestionCards } from "@/pages/chat/components/SuggestionCards";
import { DEFAULT_SUGGESTED_QUESTIONS } from "@/pages/chat/components/suggestedQuestions";
import { PERSONA } from "@/persona/persona";

const MANY = ["A", "B", "C", "D", "E"];

function cards(): HTMLElement[] {
  return screen
    .getAllByRole("button")
    .filter((b) => b.dataset.testid !== "suggestion-cards-toggle");
}

describe("SuggestionCards", () => {
  it("renders a labelled 'Try these next' section", () => {
    render(<SuggestionCards onSelect={vi.fn()} />);
    expect(screen.getByTestId("suggestion-cards")).toHaveAttribute(
      "aria-label",
      "Suggested questions",
    );
    expect(screen.getByText("Try these next")).toBeInTheDocument();
  });

  it("defaults to the persona's starter questions", () => {
    expect(DEFAULT_SUGGESTED_QUESTIONS).toEqual(PERSONA.chat.suggestedQuestions);
    render(<SuggestionCards onSelect={vi.fn()} />);
    if (DEFAULT_SUGGESTED_QUESTIONS.length === 0) {
      expect(screen.queryByTestId("suggestion-cards")).not.toBeInTheDocument();
      return;
    }
    const toggle = screen.queryByTestId("suggestion-cards-toggle");
    if (toggle !== null) fireEvent.click(toggle);
    expect(cards().map((card) => card.title)).toEqual([
      ...DEFAULT_SUGGESTED_QUESTIONS,
    ]);
  });

  it("shows only the first three cards by default", () => {
    render(<SuggestionCards suggestions={MANY} onSelect={vi.fn()} />);
    expect(cards()).toHaveLength(3);
    expect(screen.getByTestId("suggestion-cards-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("toggles between Show more and Show less", () => {
    render(<SuggestionCards suggestions={MANY} onSelect={vi.fn()} />);
    const toggle = screen.getByTestId("suggestion-cards-toggle");
    expect(toggle).toHaveTextContent("Show more");
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent("Show less");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(cards()).toHaveLength(MANY.length);
    fireEvent.click(toggle);
    expect(cards()).toHaveLength(3);
  });

  it("hides the toggle when every card already fits", () => {
    render(<SuggestionCards suggestions={["A", "B"]} onSelect={vi.fn()} />);
    expect(cards()).toHaveLength(2);
    expect(
      screen.queryByTestId("suggestion-cards-toggle"),
    ).not.toBeInTheDocument();
  });

  it("calls onSelect with the question and exposes it as a tooltip", () => {
    const onSelect = vi.fn();
    render(<SuggestionCards suggestions={["Ask me"]} onSelect={onSelect} />);
    const card = screen.getByTitle("Ask me");
    fireEvent.click(card);
    expect(onSelect).toHaveBeenCalledWith("Ask me");
  });

  it("renders nothing for an empty suggestion list", () => {
    render(<SuggestionCards suggestions={[]} onSelect={vi.fn()} />);
    expect(screen.queryByTestId("suggestion-cards")).not.toBeInTheDocument();
  });
});
