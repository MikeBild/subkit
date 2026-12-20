import { spyOn } from "bun:test";
import * as dns from "node:dns/promises";

// Fails every real `node:dns/promises` lookup and records the host, so a test
// can prove it never depends on internet DNS.
export function internetDnsTripwire(): { hosts: string[]; restore: () => void } {
  const hosts: string[] = [];
  const spy = spyOn(dns, "lookup").mockImplementation((async (hostname: string) => {
    hosts.push(hostname);
    throw new Error(`test asked internet DNS for ${hostname}`);
  }) as never);
  return { hosts, restore: () => spy.mockRestore() };
}
