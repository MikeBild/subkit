import { useState } from "react";
import {
  DETAILS_DOCKED_FROM,
  initialChatPanels,
  LIST_DOCKED_FROM,
  type PanelPreference,
  storedPanel,
} from "../model/panels";

const LIST_KEY = "sk-chat-list";
const DETAILS_KEY = "sk-chat-details";

function read(key: string): PanelPreference {
  try {
    return storedPanel(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key: string, open: boolean) {
  try {
    window.localStorage.setItem(key, open ? "open" : "closed");
  } catch {
    return;
  }
}

function docked(min: number): boolean {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(`(min-width: ${min}px)`).matches
    : window.innerWidth >= min;
}

function detailsDocked(): boolean {
  return docked(DETAILS_DOCKED_FROM);
}

export function useChatPanels() {
  const [state, setState] = useState(() =>
    initialChatPanels({
      width: window.innerWidth,
      list: read(LIST_KEY),
      details: read(DETAILS_KEY),
    }),
  );
  const setListOpen = (open: boolean) => {
    if (docked(LIST_DOCKED_FROM)) write(LIST_KEY, open);
    setState((current) => ({ ...current, listOpen: open }));
  };
  const setDetailsOpen = (open: boolean) => {
    if (docked(DETAILS_DOCKED_FROM)) write(DETAILS_KEY, open);
    setState((current) => ({ ...current, detailsOpen: open }));
  };
  const revealDetails = () => {
    if (docked(DETAILS_DOCKED_FROM)) setState((current) => ({ ...current, detailsOpen: true }));
  };
  const dismiss = () => {
    const list = docked(LIST_DOCKED_FROM) ? state.listOpen : false;
    const details =
      docked(1280) || (docked(DETAILS_DOCKED_FROM) && !state.listOpen) ? state.detailsOpen : false;
    setState({ listOpen: list, detailsOpen: details });
  };
  const afterSelect = () => {
    if (!docked(LIST_DOCKED_FROM)) setState((current) => ({ ...current, listOpen: false }));
  };
  return {
    ...state,
    setListOpen,
    setDetailsOpen,
    revealDetails,
    detailsDocked,
    dismiss,
    afterSelect,
  };
}
