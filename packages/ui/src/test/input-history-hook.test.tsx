import { expect } from "bun:test";
import { isolatedDom, setupDom } from "./dom-harness";

const isolated = isolatedDom(import.meta.path);

isolated("useInputHistory recalls entries in a field and restores the draft", async () => {
  const dom = await setupDom();
  const { act, useState } = await import("react");
  const { useInputHistory } = await import("@ui/hooks/use-input-history");
  const entries = ["newest", "older"];
  function Field({ blocked }: { blocked: boolean }) {
    const [value, setValue] = useState("draft");
    const history = useInputHistory({ entries, setValue, blocked });
    return (
      <textarea
        aria-label="field"
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        onKeyDown={history.onKeyDown}
      />
    );
  }
  await dom.render(<Field blocked={false} />);
  const field = dom.document.querySelector("textarea");
  if (!field) throw new Error("field missing");
  field.focus();
  field.setSelectionRange(0, 0);
  await dom.key("ArrowUp", {}, field);
  expect(field.value).toBe("newest");
  expect(field.selectionStart).toBe("newest".length);
  await dom.key("ArrowUp", {}, field);
  expect(field.value).toBe("older");
  await dom.key("ArrowDown", {}, field);
  await dom.key("ArrowDown", {}, field);
  expect(field.value).toBe("draft");
  expect(field.selectionStart).toBe("draft".length);
  field.setSelectionRange(0, 0);
  await dom.key("ArrowUp", {}, field);
  await dom.key("Escape", {}, field);
  expect(field.value).toBe("draft");
  expect(dom.document.activeElement).toBe(field);
  await dom.key("ArrowUp", { shiftKey: true }, field);
  expect(field.value).toBe("draft");
  await act(async () => dom.render(<Field blocked />));
  field.setSelectionRange(0, 0);
  await dom.key("ArrowUp", {}, field);
  expect(field.value).toBe("draft");
  await dom.unmount();
});
