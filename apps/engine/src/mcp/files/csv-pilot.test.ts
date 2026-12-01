import { describe, expect, test } from "bun:test";
import {
  bindOutboundCsvFiles,
  CSV_MIME_TYPE,
  csvFileInput,
  isCsvFileSchema,
  localCsvFileId,
  parseInlineCsvInput,
} from "./csv-pilot.ts";

describe("experimental MCP CSV files pilot", () => {
  test("requires an explicit local file-id wrapper", () => {
    expect(localCsvFileId({ $subkit_file_id: "fid_1" })).toBe("fid_1");
    expect(localCsvFileId({ $file: "fid_1" })).toBeNull();
    expect(localCsvFileId({ $subkit_file_id: "fid_1", extra: true })).toBeNull();
  });

  test("accepts only an explicitly CSV x-mcp-file argument", () => {
    expect(isCsvFileSchema({ "x-mcp-file": { mimeTypes: [CSV_MIME_TYPE] } })).toBe(true);
    expect(isCsvFileSchema({ "x-mcp-file": { mimeTypes: ["text/plain"] } })).toBe(false);
  });

  test("binds byte count and digest before accepting inline CSV", () => {
    const outgoing = csvFileInput({
      id: "fid_1",
      name: "report.csv",
      mimeType: CSV_MIME_TYPE,
      bytes: new TextEncoder().encode("name\\nAda\\n"),
    });
    expect(new TextDecoder().decode(parseInlineCsvInput(outgoing).bytes)).toBe("name\\nAda\\n");
    expect(() => parseInlineCsvInput({ ...outgoing, size: 1 })).toThrow("invalid_csv_size");
  });

  test("refuses any outbound local reference unless the connector, handshake and schema all opt in", async () => {
    const tool = {
      name: "import",
      description: "",
      inputSchema: { properties: { file: { "x-mcp-file": { mimeTypes: [CSV_MIME_TYPE] } } } },
    };
    const base = {
      db: {} as never,
      tenantId: "tenant",
      tool,
      arguments: { file: { $subkit_file_id: "fid_1" } },
      canReadFile: async () => true,
    };
    await expect(
      bindOutboundCsvFiles({
        ...base,
        enabled: true,
        remoteFilesExtension: true,
        canReadFile: async (id) => id !== "fid_1",
      }),
    ).rejects.toThrow("permission_denied:file:read");
    await expect(
      bindOutboundCsvFiles({ ...base, enabled: false, remoteFilesExtension: true }),
    ).rejects.toThrow("files_pilot_not_enabled_for_connector");
    await expect(
      bindOutboundCsvFiles({ ...base, enabled: true, remoteFilesExtension: false }),
    ).rejects.toThrow("remote_files_extension_not_advertised");
    await expect(
      bindOutboundCsvFiles({
        ...base,
        enabled: true,
        remoteFilesExtension: true,
        tool: { ...tool, inputSchema: { properties: { file: {} } } },
      }),
    ).rejects.toThrow("remote_argument_not_declared_as_csv_file");
  });
});
