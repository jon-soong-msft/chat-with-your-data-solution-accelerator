/**
 * Vitest coverage for <MarkdownContent>. Asserts the markdown surface
 * the chat transcript depends on (bold, lists, headings, inline code,
 * GFM strikethrough, safe external links, plain-text passthrough) and
 * the security contract that embedded raw HTML is escaped rather than
 * mounted as live DOM.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { MarkdownContent } from "@/pages/chat/components/MarkdownContent";
import type { Citation } from "@/models/chat";

describe("MarkdownContent", () => {
  it("renders bold markdown as a <strong> element", () => {
    const { container } = render(
      <MarkdownContent content="hello **world**" />,
    );
    const strong = container.querySelector("strong");
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toBe("world");
  });

  it("renders an unordered list as <ul> with <li> items", () => {
    const { container } = render(
      <MarkdownContent content={"- one\n- two"} />,
    );
    const items = container.querySelectorAll("ul li");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toBe("one");
    expect(items[1]?.textContent).toBe("two");
  });

  it("renders a heading as an <h1> element", () => {
    const { container } = render(<MarkdownContent content="# Title" />);
    const heading = container.querySelector("h1");
    expect(heading?.textContent).toBe("Title");
  });

  it("renders inline code as a <code> element", () => {
    const { container } = render(
      <MarkdownContent content={"run `npm test` now"} />,
    );
    const code = container.querySelector("code");
    expect(code?.textContent).toBe("npm test");
  });

  it("renders GFM strikethrough as a <del> element", () => {
    const { container } = render(<MarkdownContent content="~~gone~~" />);
    const del = container.querySelector("del");
    expect(del?.textContent).toBe("gone");
  });

  it("renders a link that opens in a new tab with a safe rel", () => {
    const { container } = render(
      <MarkdownContent content="[site](https://example.com)" />,
    );
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://example.com");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noreferrer");
    expect(link?.textContent).toBe("site");
  });

  it("renders plain text unchanged", () => {
    const { container } = render(
      <MarkdownContent content="just plain text" />,
    );
    expect(container.textContent).toContain("just plain text");
  });

  it("does not mount embedded raw HTML as live nodes (no rehype-raw)", () => {
    const { container } = render(
      <MarkdownContent content={"before <script>danger()</script> after"} />,
    );
    // Raw HTML is escaped, not parsed into live elements.
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("before");
    expect(container.textContent).toContain("after");
  });

  it("applies the optional className to the wrapper element", () => {
    const { container } = render(
      <MarkdownContent content="x" className="my-wrap" />,
    );
    const wrapper = container.querySelector(".my-wrap");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.textContent).toContain("x");
  });

  it("renders a ^K^ token as a <sup> element when enableSupersub is set", () => {
    const { container } = render(
      <MarkdownContent content="the plan ^1^ works" enableSupersub />,
    );
    const sup = container.querySelector("sup");
    expect(sup).not.toBeNull();
    expect(sup?.textContent).toBe("1");
  });

  it("leaves a ^K^ token as literal text when enableSupersub is not set", () => {
    const { container } = render(
      <MarkdownContent content="the plan ^1^ works" />,
    );
    expect(container.querySelector("sup")).toBeNull();
    expect(container.textContent).toContain("^1^");
  });
});

describe("MarkdownContent inline citations", () => {
  const webCitation: Citation = {
    id: "doc-web",
    title: "Benefits Handbook",
    url: "https://example.com/resolutions.pdf",
    snippet: "snippet",
    score: 0.5,
    metadata: {},
  };
  const unlinkedCitation: Citation = {
    id: "doc-none",
    title: "",
    url: "",
    snippet: "snippet",
    score: null,
    metadata: {},
  };

  it("renders a #cite-K token as a superscript [K] link to the source document", () => {
    const { container } = render(
      <MarkdownContent
        content="Annual leave needs manager approval [1](#cite-1)."
        citations={[webCitation]}
      />,
    );
    const sup = container.querySelector("sup");
    expect(sup?.textContent).toBe("[1]");
    const link = sup?.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      "https://example.com/resolutions.pdf",
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noreferrer");
    expect(link?.getAttribute("title")).toBe("Benefits Handbook");
    expect(link?.getAttribute("aria-label")).toBe(
      "Source 1: Benefits Handbook",
    );
  });

  it("renders a plain superscript with a fallback tooltip when the citation has no document", () => {
    const { container } = render(
      <MarkdownContent content="claim [1](#cite-1)" citations={[unlinkedCitation]} />,
    );
    const sup = container.querySelector("sup");
    expect(sup?.textContent).toBe("[1]");
    expect(sup?.querySelector("a")).toBeNull();
    expect(sup?.querySelector("span")?.getAttribute("title")).toBe(
      "Citation 1",
    );
  });

  it("renders an unresolvable #cite-K token as an ordinary link", () => {
    const { container } = render(
      <MarkdownContent content="claim [9](#cite-9)" citations={[webCitation]} />,
    );
    expect(container.querySelector("sup")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("#cite-9");
  });

  it("does not treat #cite-K tokens as citations when no citations are supplied", () => {
    const { container } = render(<MarkdownContent content="claim [1](#cite-1)" />);
    expect(container.querySelector("sup")).toBeNull();
  });

  it("renders a superscript button that hands the citation to onCitationClick", () => {
    const onCitationClick = vi.fn();
    const { container, getByRole } = render(
      <MarkdownContent
        content="claim [1](#cite-1)"
        citations={[webCitation]}
        onCitationClick={onCitationClick}
      />,
    );
    const button = getByRole("button", {
      name: "Source 1: Benefits Handbook",
    });
    expect(button.closest("sup")).not.toBeNull();
    expect(button.textContent).toBe("[1]");
    expect(button.getAttribute("title")).toBe("Benefits Handbook");
    expect(container.querySelector("sup a")).toBeNull();
    fireEvent.click(button);
    expect(onCitationClick).toHaveBeenCalledWith(webCitation);
  });

  it("activates the superscript button from the keyboard", () => {
    const onCitationClick = vi.fn();
    const { getByRole } = render(
      <MarkdownContent
        content="claim [1](#cite-1)"
        citations={[webCitation]}
        onCitationClick={onCitationClick}
      />,
    );
    const button = getByRole("button", {
      name: "Source 1: Benefits Handbook",
    });
    expect(button).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: " " });
    fireEvent.keyDown(button, { key: "a" });
    expect(onCitationClick).toHaveBeenCalledTimes(2);
  });

  it("keeps the same marker node across re-renders with a new citations array", () => {
    const onCitationClick = vi.fn();
    const { getByRole, rerender } = render(
      <MarkdownContent
        content="claim [1](#cite-1)"
        citations={[webCitation]}
        onCitationClick={onCitationClick}
      />,
    );
    const before = getByRole("button", { name: "Source 1: Benefits Handbook" });
    rerender(
      <MarkdownContent
        content="claim [1](#cite-1)"
        citations={[{ ...webCitation }]}
        onCitationClick={onCitationClick}
      />,
    );
    const after = getByRole("button", { name: "Source 1: Benefits Handbook" });
    expect(after).toBe(before);
    fireEvent.click(before);
    expect(onCitationClick).toHaveBeenCalledTimes(1);
  });
});
