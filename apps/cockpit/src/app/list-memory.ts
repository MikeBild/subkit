import type { ListMemory } from "@ui/lib/table";
import {
  readListReturn,
  rememberListReturn,
  settleListReturn,
} from "@/components/cockpit/patterns/list-return";
import { routerPath } from "./links";

export function listMemory(): ListMemory {
  const path = () => routerPath(window.location.pathname);
  return {
    read: () => readListReturn(path()),
    settle: () => settleListReturn(path()),
    remember: (entry) => rememberListReturn(path(), { ...entry, search: window.location.search }),
  };
}
