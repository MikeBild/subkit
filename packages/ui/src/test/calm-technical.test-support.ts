export function technicalErrors(root: ParentNode, title: string, open = false): string[] {
  const toggles = [...root.querySelectorAll("button[aria-expanded], details")];
  const errors: string[] = [];
  if (toggles.length !== 1) errors.push("disclosure count");
  const toggle = toggles[0];
  if (
    (toggle?.tagName === "DETAILS"
      ? toggle.querySelector(":scope > summary")?.textContent?.trim()
      : toggle?.textContent?.trim()) !== title
  )
    errors.push("disclosure name");
  if (
    (toggle?.tagName === "DETAILS"
      ? String(toggle.hasAttribute("open"))
      : toggle?.getAttribute("aria-expanded")) !== String(open)
  )
    errors.push("disclosure state");
  const panel =
    toggle?.tagName === "DETAILS"
      ? toggle
      : toggle?.parentElement?.querySelector(":scope > [data-layout]");
  if (open && !panel) errors.push("missing technical panel");
  for (const node of root.querySelectorAll(
    'kbd, samp, tt, code, pre, .font-mono, [style*="monospace"], [style*="--font-mono"]',
  )) {
    if (!open || !panel?.contains(node)) errors.push("escaped technical content");
  }
  return errors;
}
