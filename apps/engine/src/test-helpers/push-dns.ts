import { afterAll, beforeAll, spyOn } from "bun:test";
import * as dns from "node:dns/promises";
import { _installEgressLookupForTests } from "../connectors/egress-guard.ts";

// A public address, so strict egress accepts the push endpoint without asking DNS.
export const PUSH_TEST_ADDRESS = "93.184.216.34";

// Answers every egress-guard lookup in this test file with PUSH_TEST_ADDRESS,
// including lookups made by the in-process HTTP server, so push delivery tests
// never wait on internet DNS. Records the resolved hosts.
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
