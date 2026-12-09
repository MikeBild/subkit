export type PanelPreference = "open" | "closed" | null;

export const LIST_DOCKED_FROM = 768;
export const DETAILS_DOCKED_FROM = 1024;

export function storedPanel(value: string | null): PanelPreference {
  return value === "open" || value === "closed" ? value : null;
}

export function initialChatPanels(input: {
  width: number;
  list: PanelPreference;
  details: PanelPreference;
}): { listOpen: boolean; detailsOpen: boolean } {
  const listDocked = input.width >= LIST_DOCKED_FROM;
  const detailsDocked = input.width >= DETAILS_DOCKED_FROM;
  return {
    listOpen: listDocked && input.list !== "closed",
    detailsOpen: detailsDocked && input.details === "open",
  };
}
