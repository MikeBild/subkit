export const FLOW_ITEM_MIN = { compact: 152, large: 208 } as const;
export const FLOW_GAP = 8;
export const FLOW_ARROW = 20;

export type FlowDensity = keyof typeof FLOW_ITEM_MIN;

export function flowColumns(
  width: number | null,
  count: number,
  density: FlowDensity,
  maxColumns = count,
): number {
  if (width === null || width <= 0 || count <= 1) return 1;
  const slot = FLOW_ITEM_MIN[density] + FLOW_ARROW + FLOW_GAP;
  const fit = Math.floor((width + FLOW_GAP) / slot);
  const widest = Math.max(1, Math.min(fit, count, Math.max(1, maxColumns)));
  const rows = Math.ceil(count / widest);
  return Math.ceil(count / rows);
}

export type FlowArrow = "next" | "turn" | "down" | "end";

export function flowArrow(index: number, count: number, columns: number): FlowArrow {
  if (index >= count - 1) return "end";
  if (columns <= 1) return "down";
  return (index + 1) % columns === 0 ? "turn" : "next";
}
