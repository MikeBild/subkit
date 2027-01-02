export type PanelPreference = "open" | "closed" | null;

export const LIST_DOCKED_FROM = 768;
export const DETAILS_DOCKED_FROM = 1024;
export const DETAILS_DOCKED_BESIDE_LIST_FROM = 1280;

export function detailsDockedFrom(listOpen: boolean): number {
  return listOpen ? DETAILS_DOCKED_BESIDE_LIST_FROM : DETAILS_DOCKED_FROM;
}

export function storedPanel(value: string | null): PanelPreference {
  return value === "open" || value === "closed" ? value : null;
}

export function initialChatPanels(input: {
  width: number;
  list: PanelPreference;
  details: PanelPreference;
}): { listOpen: boolean; detailsOpen: boolean } {
  const listOpen = input.width >= LIST_DOCKED_FROM && input.list !== "closed";
  return {
    listOpen,
    detailsOpen: input.width >= detailsDockedFrom(listOpen) && input.details === "open",
  };
}
