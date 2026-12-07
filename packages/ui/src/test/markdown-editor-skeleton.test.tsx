import { describe, expect, it } from "bun:test";
import { UiProvider } from "@ui/lib/ui-context";
import { MarkdownEditor, MarkdownEditorSkeleton } from "@ui/organisms/markdown-editor";
import { JSDOM } from "jsdom";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const dom = (node: ReactNode) =>
  new JSDOM(renderToStaticMarkup(<UiProvider lang="en">{node}</UiProvider>)).window.document;

describe("markdown editor skeleton", () => {
  it("draws the frame, toolbar, split panes and footer of the loaded editor", () => {
    const loaded = dom(<MarkdownEditor value="# Runbook" onChange={() => {}} />);
    const loading = dom(<MarkdownEditorSkeleton />);
    const frame = (doc: Document, slot: string) => doc.querySelector(`[data-slot=${slot}]`);
    const editor = frame(loaded, "markdown-editor");
    const skeleton = frame(loading, "markdown-editor-skeleton");
    expect(skeleton?.getAttribute("aria-hidden")).toBe("true");
    expect(skeleton?.className).toBe(editor?.className ?? "");
    const parts = (node: Element | null | undefined) =>
      [...(node?.children ?? [])].map((child) => child.className);
    expect(parts(skeleton)).toEqual(parts(editor));
    const tools = (node: Element | null | undefined) =>
      node?.firstElementChild?.firstElementChild?.children.length ?? 0;
    expect(tools(skeleton)).toBe(loaded.querySelectorAll("[role=toolbar] > button").length);
    expect(tools(skeleton)).toBeGreaterThan(0);
  });
});
