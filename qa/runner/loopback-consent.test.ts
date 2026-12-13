import { expect, test } from "bun:test";

const { decide } = await import(
  new URL(
    "../exploratory/operator-reaches-local-http-service-on-every-loopback-address/journey.mjs",
    import.meta.url,
  ).href
);

const observation = () => ({
  targets: [
    ["localhost", "127.0.0.1"],
    ["127.0.0.2", "127.0.0.2"],
    ["[::1]", "::1"],
  ].map(([address, listen]) => ({
    address,
    listen,
    marker: "fixture",
    connector_auth_type: "none",
    elsewhere: 0,
    probe: { status: 200, body: { ok: true } },
    probe_hits: [{ method: "GET", path: "/qa/fixture/probe", listen, authorization: "absent" }],
    denied: {
      status: 409,
      body: { code: "approval_required", details: { reason: { class: "egress" } } },
    },
    denied_hits: [],
    authorization: { status: 200 },
    cleanup: { status: 200 },
    call: { status: 200, body: { status: 200, body: { ok: true, service: listen } } },
    call_hits: [{ method: "GET", path: "/qa/fixture/call", listen, authorization: "absent" }],
  })),
});

test("bug #1395: immediate disclosure without Egress consent must fail", () => {
  const o = observation();
  o.targets[0]!.denied = { status: 200, body: { code: "", details: { reason: { class: "" } } } };
  expect(decide(o)).toBe("failed");
});
test("consent followed by independent full-response readback passes for all loopbacks", () => {
  expect(decide(observation())).toBe("passed");
});
for (const field of [
  "status",
  "code",
  "class",
  "delivery",
  "authorization",
  "cleanup",
  "sign-in",
  "readback",
]) {
  test(`consent journey rejects incorrect ${field}`, () => {
    const o = observation();
    const t = o.targets[2]!;
    if (field === "status") t.denied.status = 403;
    if (field === "code") t.denied.body.code = "forbidden";
    if (field === "class") t.denied.body.details.reason.class = "read";
    if (field === "delivery") (t.denied_hits as unknown[]).push(t.call_hits[0]);
    if (field === "authorization") t.authorization.status = 403;
    if (field === "cleanup") t.cleanup.status = 409;
    if (field === "sign-in") t.call_hits[0]!.authorization = "present";
    if (field === "readback") t.call_hits = [];
    expect(decide(o)).toBe("failed");
  });
}
