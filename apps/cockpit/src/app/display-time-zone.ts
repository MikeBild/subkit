import { useSetup } from "@/api/setup";
import { displayTimeZone } from "@/lib/timezones";
import { useSession } from "./session";

export function useDisplayTimeZone(): string {
  const session = useSession();
  const setup = useSetup();
  return displayTimeZone([setup.data?.timezone, session.tenant.timezone]);
}
