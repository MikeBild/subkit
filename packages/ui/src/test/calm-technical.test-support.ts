export function technicalErrors(root: ParentNode, title: string, open = false): string[] {
  const toggles = [...root.querySelectorAll("button[aria-expanded]")];
  const errors: string[] = [];
  if (toggles.length !== 1) errors.push("disclosure count");
  const toggle = toggles[0];
  if (toggle?.textContent?.trim() !== title) errors.push("disclosure name");
  if (toggle?.getAttribute("aria-expanded") !== String(open)) errors.push("disclosure state");
  // TechDetail's conditional content region owns data-layout; the toggle wrapper
  // also contains the button and must never count as disclosed content.
  const panel = toggle?.parentElement?.querySelector(":scope > [data-layout]");
  if (open && !panel) errors.push("missing technical panel");
  for (const node of root.querySelectorAll('code, pre, .font-mono, [style*="monospace"]')) {
    if (!open || !panel?.contains(node)) errors.push("escaped technical content");
  }
  return errors;
}
