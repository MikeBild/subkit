import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type LoggedRequest,
  recordCockpitNetwork,
} from "../exploratory/operator-trusts-local-https-with-own-ca/journey.mjs";

const root = resolve(import.meta.dir, "../..");
const base = "http://localhost:4100";

function recorder() {
  const context = new EventEmitter();
  const cdp = Object.assign(new EventEmitter(), { send: async () => ({}) });
  const http: LoggedRequest[] = [];
  const finish = recordCockpitNetwork(context, base, http, cdp);
  const load = (requestId: string, path: string, wire: number | null, early = false) => {
    const url = base + path;
    const request = { method: () => "GET", url: () => url };
    const sent = () =>
      cdp.emit("Network.requestWillBeSent", { requestId, request: { url, method: "GET" } });
    const extra = () =>
      wire === null ||
      cdp.emit("Network.responseReceivedExtraInfo", { requestId, statusCode: wire, headers: {} });
    if (early) extra();
    sent();
    if (!early) extra();
    context.emit("request", request);
    context.emit("response", { request: () => request, status: () => 200, headers: () => ({}) });
    context.emit("requestfinished", request);
  };
  return { cdp, http, finish, load };
}

test("a revalidated asset is claimed with the status the Engine logs", async () => {
  const { cdp, http, finish, load } = recorder();
  load("1", "/cockpit/favicon.svg", 200);
  load("2", "/cockpit/favicon.svg", 304);
  load("3", "/cockpit/favicon.svg", 304, true);
  load("4", "/v1/connectors", 200);
  const rows = await finish();
  expect(http.map(({ path, status }) => [path, status])).toEqual([
    ["/cockpit/favicon.svg", 200],
    ["/cockpit/favicon.svg", 304],
    ["/cockpit/favicon.svg", 304],
    ["/v1/connectors", 200],
  ]);
  expect(rows.map((row) => row.status)).toEqual([200, 200, 200, 200]);
  expect(cdp.listenerCount("Network.responseReceivedExtraInfo")).toBe(0);
});

test("a response without a wire record keeps the browser status", async () => {
  const { http, finish, load } = recorder();
  load("1", "/cockpit/favicon.svg", null);
  await finish();
  expect(http[0]?.status).toBe(200);
});

test("the journey opens the connectors where the Cockpit keeps them", () => {
  const source = readFileSync(
    join(root, "qa/exploratory/operator-trusts-local-https-with-own-ca/journey.mjs"),
    "utf8",
  );
  const navigation = readFileSync(join(root, "apps/cockpit/src/app/navigation.ts"), "utf8");
  const place = (id: string) =>
    navigation.split(`id: "${id}",`)[1]?.match(/place: "([a-z]+)"/)?.[1];
  expect(place("connectors")).toBe("settings");
  expect(place("settings")).toBe("header");
  expect(source).toContain("getByTestId('nav-settings')");
  expect(source).toContain("getByTestId('settings-area-nav-connectors').click()");
  expect(source).not.toContain("getByTestId('nav-connectors')");
});

test("the form opens on a web address and shows the warning the verdict expects", () => {
  const form = readFileSync(
    join(root, "apps/cockpit/src/features/connectors/ui/create-connector.tsx"),
    "utf8",
  );
  const create = readFileSync(join(root, "apps/cockpit/src/lib/i18n/create.ts"), "utf8");
  const source = readFileSync(
    join(root, "qa/exploratory/operator-trusts-local-https-with-own-ca/journey.mjs"),
    "utf8",
  );
  expect(form).toMatch(/target: "web",\s+source: "address",/);
  const english = (key: string) => create.split(`"${key}":`)[1]?.match(/"([^"]+)"/)?.[1] ?? "";
  expect(english("create.connector.tls.skipVerify")).toMatch(/verify certificate \(local only\)/i);
  expect(source).toContain(`'${english("create.connector.tls.skipVerifyWarning")}'`);
});
