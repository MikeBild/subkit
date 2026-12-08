import { expect, mock, test } from "bun:test";
import type { Executor } from "../../db/client.ts";
import { runWithTestEnv } from "../../test-helpers/determinism/env.ts";
import { _withDriverFetchForTests } from "./fetch-seam.ts";
import { executePlannedHttpRequest } from "./http.ts";

const strictModeExec = {} as Executor;

for (const [target, reason] of [
  ["127.0.0.1", "local_target_from_remote_origin"],
  ["10.0.0.1", "private_ip_blocked"],
]) {
  test(`strict HTTP execution refuses redirect to ${target} before dispatch`, async () => {
    const fetchImpl = mock(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: `https://${target}/private` },
        }),
    );
    await runWithTestEnv({ NODE_ENV: "production" }, () =>
      _withDriverFetchForTests(fetchImpl as unknown as typeof fetch, async () => {
        await expect(
          executePlannedHttpRequest({
            exec: strictModeExec,
            tenant_id: "fixture",
            method: "GET",
            url: new URL("https://93.184.216.34/fixture"),
            headers: {},
            signal: new AbortController().signal,
          }),
        ).rejects.toThrow(reason);
      }),
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
}
