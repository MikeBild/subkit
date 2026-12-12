function disclosureName(node: Element | null | undefined): string | undefined {
  if (!node) return undefined;
  const ids = node.getAttribute("aria-labelledby")?.trim().split(/\s+/);
  const labels = ids
    ?.map((id) => node.ownerDocument.getElementById(id))
    .filter((el) => el !== null);
  if (labels?.length) return labels.map((el) => el.textContent?.trim()).join(" ");
  return node.getAttribute("aria-label")?.trim() || node.textContent?.trim();
}

export function technicalErrors(root: ParentNode, title: string, open = false): string[] {
  const toggles = [...root.querySelectorAll("button[aria-expanded], details")];
  const errors: string[] = [];
  if (toggles.length !== 1) errors.push("disclosure count");
  const toggle = toggles[0];
  if (
    (toggle?.tagName === "DETAILS"
      ? disclosureName(toggle.querySelector(":scope > summary"))
      : disclosureName(toggle)) !== title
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
  for (const node of root.querySelectorAll("kbd, samp, tt, code, pre, [class], [style]")) {
    const mono =
      node.matches('kbd, samp, tt, code, pre, [style*="monospace"], [style*="--font-mono"]') ||
      /courier|consolas|menlo|sf[ -]?mono|liberation mono|dejavu sans mono/i.test(
        node.getAttribute("style") ?? "",
      ) ||
      [...node.classList].some((token) => token.split(":").at(-1) === "font-mono");
    if (mono && (!open || !panel?.contains(node))) errors.push("escaped technical content");
  }
  return errors;
}
