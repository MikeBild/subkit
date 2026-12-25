import { afterAll, beforeAll, spyOn } from "bun:test";
import * as dns from "node:dns/promises";
import { _installEgressLookupForTests } from "../connectors/egress-guard.ts";

export const PUSH_TEST_ADDRESS = "93.184.216.34";

export function usePushTestDns(): { hosts: string[] } {
  const hosts: string[] = [];
  let restore: (() => void) | null = null;
  beforeAll(() => {
    restore = _installEgressLookupForTests(async (hostname) => {
      hosts.push(hostname);
      return [{ address: PUSH_TEST_ADDRESS, family: 4 }];
    });
  });
  afterAll(() => {
    restore?.();
    restore = null;
  });
  return { hosts };
}

export function internetDnsTripwire(): { hosts: string[]; restore: () => void } {
  const hosts: string[] = [];
  const spy = spyOn(dns, "lookup").mockImplementation((async (hostname: string) => {
    hosts.push(hostname);
    throw new Error(`test asked internet DNS for ${hostname}`);
  }) as never);
  return { hosts, restore: () => spy.mockRestore() };
}
