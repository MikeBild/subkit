import { describe, expect, test } from "bun:test";
import { MAX_INLINE_BYTES } from "@shared/files-constants.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { Db } from "../../db/index.ts";
import { type ChannelFileScope, downloadChannelFiles, resultFiles } from "../channel-files.ts";
import type { ChannelGateway } from "../gateway.ts";
import { CHANNEL_NOTICES } from "../i18n/channel-notices.ts";

const PRINCIPAL: ResolvedPrincipal = {
  provider: "chat",
  kind: "user",
  id: "u1",
  tenant_id: "t1",
  roles: [],
};

function scope(download?: ChannelGateway["download"]) {
  const told: string[] = [];
  const gateway: ChannelGateway = {
    platform: "telegram",
    send: async () => ({ platform_message_id: "x" }),
    update: async () => {},
    ...(download ? { download } : {}),
  };
  const files: ChannelFileScope = {
    gateway,
    link: { db: {} as Db, tenant_id: "t1", principal: PRINCIPAL, request_source: "chat" },
    notices: CHANNEL_NOTICES.en,
    notify: async (text) => {
      told.push(text);
    },
  };
  return { files, told };
}

describe("channel files in", () => {
  test("a file above the Cockpit limit is refused before it is downloaded", async () => {
    let downloads = 0;
    const { files, told } = scope(async () => {
      downloads += 1;
      return new Uint8Array(1);
    });
    const stored = await downloadChannelFiles(files, [
      { name: "huge.mov", size: MAX_INLINE_BYTES + 1 },
    ]);
    expect(stored).toEqual([]);
    expect(downloads).toBe(0);
    expect(told[0]).toContain("“huge.mov” is larger than");
    expect(told[0]).toContain("ZIP");
  });

  test("bytes above the limit are refused after the download", async () => {
    const { files, told } = scope(async () => new Uint8Array(MAX_INLINE_BYTES + 1));
    expect(await downloadChannelFiles(files, [{ name: "big.bin" }])).toEqual([]);
    expect(told[0]).toContain("larger than");
  });

  test("a file within the limit comes back with its bytes", async () => {
    const { files, told } = scope(async () => new Uint8Array([7]));
    expect(await downloadChannelFiles(files, [{ name: "a.txt", mime_type: "text/plain" }])).toEqual(
      [{ name: "a.txt", mime_type: "text/plain", bytes: new Uint8Array([7]) }],
    );
    expect(told).toEqual([]);
  });

  test("a channel that cannot download tells the person to use the Cockpit", async () => {
    const { files, told } = scope();
    expect(await downloadChannelFiles(files, [{ name: "a.txt" }])).toEqual([]);
    expect(told).toEqual(["“a.txt” could not be attached. Upload it in the Cockpit."]);
  });
});

describe("channel files out", () => {
  test("finds output files of runs in the turn's tool results once each", () => {
    const envelope = {
      file: { $file: "fid_00000000-0000-4000-8000-000000000001" },
      filename: "report.csv",
      content_type: "text/csv",
      size_bytes: 12,
    };
    const files = resultFiles({
      events: [
        {
          type: "tool_result",
          call_id: "c1",
          tool: "run_workflow",
          output: { execution_id: "e1", output: envelope },
        },
        {
          type: "tool_result",
          call_id: "c2",
          tool: "get_execution",
          output: { execution_id: "e1", output: { body: envelope } },
        },
        { type: "tool_result", call_id: "c3", tool: "list_workflows", output: { items: [] } },
        { type: "text_delta", text: "done" },
      ],
    });
    expect(files).toEqual([
      {
        execution_id: "e1",
        ref: {
          file_id: "fid_00000000-0000-4000-8000-000000000001",
          name: "report.csv",
          mime: "text/csv",
          size: 12,
        },
      },
    ]);
  });
});
