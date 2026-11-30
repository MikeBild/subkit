import { expect, test } from "bun:test";
import { CATALOGS, type TranslationKey } from "@/lib/i18n";
import { connectorProbeFailureLine, dockerHostAlternative } from "./connector-page.tsx";

const en = (key: TranslationKey) => CATALOGS.en[key];

test("keeps the complete MCP target when offering the Docker host", () => {
  expect(
    dockerHostAlternative(
      "https://localhost:3100/mcp?version=1",
      "Unable to connect. Inside the container, localhost is the engine itself; use https://host.docker.internal:3100/mcp?version=1",
    ),
  ).toBe("https://host.docker.internal:3100/mcp?version=1");
});

test("does not offer a Docker host retry without the engine hint", () => {
  expect(dockerHostAlternative("http://localhost:3100/mcp", "Connection refused")).toBeNull();
  expect(
    dockerHostAlternative("http://service:3100/mcp", "use http://host.docker.internal:3100/mcp"),
  ).toBeNull();
});

test("keeps raw transport diagnostics out of the connector status", () => {
  const line = connectorProbeFailureLine(null, en);
  expect(line).toContain("Check the address and network");
  expect(line).not.toContain("ECONNREFUSED");
});
