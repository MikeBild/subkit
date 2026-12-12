import { expect, test } from "bun:test";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { NoteSheetSkeleton } from "./note-sheet";
import { NotesListSkeleton } from "./notes-list";

test("the notes skeleton keeps the group heading, hint and panel rows", () => {
  const html = render(<NotesListSkeleton rows={2} />);
  expect(html).toContain("grid gap-5");
  expect(html).toContain("grid gap-0.5");
  expect(html).toContain("px-4 py-1");
  expect(html.split("flex min-h-11 w-full flex-wrap items-center gap-3").length).toBe(3);
});

test("the note sheet skeleton keeps the why heading and the technical section", () => {
  const html = render(<NoteSheetSkeleton />, "en");
  expect(html).toContain(translate("en", "common.technical"));
  expect(html).toContain("border-s-2 ps-3");
});
