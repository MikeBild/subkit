import { expect, mock, test } from "bun:test";
import { fetchWithEgressGuard, guardedFetch } from "./egress-fetch.ts";

const strict = { mode: "strict" as const };
const start = "https://93.184.216.34/start";

test("validates a redirect target before another request is dispatched", async () => {
  const fetchImpl = mock(
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/private" },
      }),
  );
  await expect(
    fetchWithEgressGuard(start, {}, strict, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  ).rejects.toThrow();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test("strict redirect DNS answers are checked at each hop", async () => {
  const fetchImpl = mock(
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://rebind.example/private" },
      }),
  );
  await expect(
    fetchWithEgressGuard(start, {}, strict, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      lookupImpl: async () => [{ address: "10.0.0.1", family: 4 }],
    }),
  ).rejects.toThrow("private_ip_resolved");
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test("unresolved initial host never reaches the fetch implementation", async () => {
  const fetchImpl = mock(async () => new Response("unexpected"));
  await expect(
    fetchWithEgressGuard("https://unresolved.example/", {}, strict, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      lookupImpl: async () => {
        throw new Error("lookup failed");
      },
    }),
  ).rejects.toThrow("dns_resolution_failed");
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("cross-origin GET redirect drops all caller headers", async () => {
  const calls: RequestInit[] = [];
  const fetchImpl = mock(async (_url: URL | string | Request, init?: RequestInit) => {
    calls.push(init ?? {});
    return calls.length === 1
      ? new Response(null, { status: 302, headers: { location: "https://1.1.1.1/target" } })
      : new Response("done");
  });
  const response = await fetchWithEgressGuard(
    start,
    {
      headers: { authorization: "synthetic", "x-api-key": "synthetic", cookie: "synthetic" },
    },
    strict,
    { fetchImpl: fetchImpl as unknown as typeof fetch },
  );
  expect(await response.text()).toBe("done");
  expect(calls[0]?.redirect).toBe("manual");
  expect(Object.fromEntries(new Headers(calls[1]?.headers))).toEqual({ host: "1.1.1.1" });
});

test("manual authority boundary returns redirect without following it", async () => {
  const fetchImpl = mock(
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://127.0.0.1/private" },
      }),
  );
  const response = await fetchWithEgressGuard(start, { redirect: "manual" }, strict, {
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  expect(response.status).toBe(302);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test("refuses cross-origin body replay", async () => {
  const fetchImpl = mock(
    async () =>
      new Response(null, {
        status: 307,
        headers: { location: "https://1.1.1.1/target" },
      }),
  );
  await expect(
    fetchWithEgressGuard(start, { method: "POST", body: "synthetic" }, strict, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  ).rejects.toThrow("redirect_cross_origin_body");
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test("caps a public redirect cycle", async () => {
  const fetchImpl = mock(
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: start },
      }),
  );
  await expect(
    fetchWithEgressGuard(start, {}, strict, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  ).rejects.toThrow("redirect_limit");
  expect(fetchImpl).toHaveBeenCalledTimes(11);
});

test("permissive self-hosting retains original fetch redirect policy", async () => {
  const fetchImpl = mock(async () => new Response("private fixture"));
  await fetchWithEgressGuard(
    "http://localhost/",
    { redirect: "follow" },
    { mode: "permissive" },
    {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    },
  );
  expect(fetchImpl).toHaveBeenCalledWith("http://localhost/", { redirect: "follow" });
});

test("the socket target uses the checked answer while Host and TLS retain the logical origin", async () => {
  let lookups = 0;
  let target = "";
  let options: RequestInit & {
    tls?: { serverName?: string; rejectUnauthorized?: boolean };
    proxy?: unknown;
  } = {};
  const fetchImpl = async (input: URL | string | Request, init?: RequestInit) => {
    target = String(input);
    options = init ?? {};
    return new Response("done");
  };
  const response = await fetchWithEgressGuard(
    "https://origin.example.test:8443/path?x=1",
    {},
    strict,
    {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      lookupImpl: async () => {
        lookups += 1;
        return [{ address: lookups === 1 ? "93.184.216.34" : "127.0.0.1", family: 4 }];
      },
    },
  );
  expect(lookups).toBe(1);
  expect(target).toBe("https://93.184.216.34:8443/path?x=1");
  expect(new Headers(options.headers).get("host")).toBe("origin.example.test:8443");
  expect(options.tls).toEqual({ serverName: "origin.example.test", rejectUnauthorized: true });
  expect(options.proxy).toBe(false);
  expect(response.url).toBe("https://origin.example.test:8443/path?x=1");
  expect(response.clone().url).toBe(response.url);
});

test("caller-specific socket, proxy and TLS options cannot bypass strict transport", async () => {
  let options: Record<string, unknown> = {};
  const fetchImpl = async (_input: unknown, init?: RequestInit) => {
    options = init as Record<string, unknown>;
    return new Response("done");
  };
  const init = {
    unix: "/tmp/unsafe-fixture.sock",
    proxy: "http://127.0.0.1:9000",
    session: {},
    tls: { rejectUnauthorized: false, serverName: "wrong.example" },
  };
  await fetchWithEgressGuard(start, init as RequestInit, strict, {
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  expect(options.unix).toBeUndefined();
  expect(options.session).toBeUndefined();
  expect(options.proxy).toBe(false);
  expect(options.tls).toEqual({ serverName: "93.184.216.34", rejectUnauthorized: true });
});

test("mixed DNS answers are all checked before a preferred address is pinned", async () => {
  const fetchImpl = mock(async () => new Response("unexpected"));
  await expect(
    fetchWithEgressGuard("https://mixed.example.test", {}, strict, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      lookupImpl: async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "::1", family: 6 },
      ],
    }),
  ).rejects.toThrow("private_ip_resolved");
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("IPv6-only destinations are dialed as IP literals with their original Host", async () => {
  let target = "";
  const fetchImpl = async (url: URL | string | Request, init?: RequestInit) => {
    target = String(url);
    expect(new Headers(init?.headers).get("host")).toBe("ipv6.example.test");
    return new Response("done");
  };
  await fetchWithEgressGuard("https://ipv6.example.test/path", {}, strict, {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    lookupImpl: async () => [{ address: "2606:4700:4700::1111", family: 6 }],
  });
  expect(target).toBe("https://[2606:4700:4700::1111]/path");
});

test("an explicitly configured proxy uses its approved address and ignores ambient proxy exclusions", async () => {
  let proxy: unknown;
  await fetchWithEgressGuard("https://target.example.test/path", {}, strict, {
    proxy_url: "http://proxy.example.test:8080",
    lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: Object.assign(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        proxy = init && "proxy" in init ? init.proxy : undefined;
        return new Response("done");
      },
      { preconnect: () => {} },
    ),
  });
  expect(proxy).toEqual({ url: "http://93.184.216.34:8080/", respectNoProxy: false });
});

for (const override of [false, true]) {
  test(`bug #1223: remote Request preserves no-store from ${override ? "init" : "Request"}`, async () => {
    const caches: (RequestCache | undefined)[] = [];
    const transport = Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        caches.push(init?.cache ?? (input instanceof Request ? input.cache : undefined));
        return new Response("ok");
      },
      { preconnect() {} },
    ) as typeof fetch;
    const response = await guardedFetch({ mode: "permissive", remote_origin: true }, transport)(
      new Request(start, { cache: override ? "default" : "no-store" }),
      override ? { cache: "no-store" } : undefined,
    );
    expect(await response.text()).toBe("ok");
    expect(caches).toEqual(["no-store"]);
  });
}

test("OAuth transport preserves a granted local request through the checked fetch path", async () => {
  const origin = "http://127.0.0.1:8431";
  const send = mock(async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("manual");
    return new Response(null, { status: 201 });
  });
  const fetchLocal = guardedFetch(
    {
      mode: "permissive",
      local_mcp: { origin },
      local_mcp_granted: true,
      require_https_outside_local_scope: true,
    },
    Object.assign(send, { preconnect() {} }),
  );
  expect((await fetchLocal(new Request(origin, { method: "POST" }))).status).toBe(201);
  expect(send).toHaveBeenCalledTimes(1);
});

test.each(["http", "https"])(
  "Docker refusal diagnostics use the default %s port and omit URL secrets",
  async (scheme) => {
    const url = `${scheme}://host.docker.internal/private?token=synthetic#fragment`;
    const error = Object.assign(new Error(`Unable to connect to ${url}`), { code: "ECONNREFUSED" });
    const fetchImpl = Object.assign(
      async () => {
        throw error;
      },
      { preconnect: () => {} },
    );
    await expect(
      fetchWithEgressGuard(
        url,
        {},
        {
          mode: "strict",
          local_mcp: { origin: url },
          local_mcp_granted: true,
        },
        { fetchImpl, lookupImpl: async () => [{ address: "172.17.0.1", family: 4 }] },
      ),
    ).rejects.toBe(error);
    expect(error.message).toBe(
      `connect ECONNREFUSED host.docker.internal:${scheme === "https" ? "443" : "80"}`,
    );
  },
);

test.each([
  "http://localhost:8931",
  "https://example.com",
  "http://host.docker.internal.example.com",
])("refusals for %s retain their original message", async (url) => {
  const error = Object.assign(new Error("original refusal"), { code: "ECONNREFUSED" });
  const fetchImpl = Object.assign(
    async () => {
      throw error;
    },
    { preconnect: () => {} },
  );
  await expect(
    fetchWithEgressGuard(
      url,
      {},
      {
        mode: "permissive",
        local_mcp: { origin: url },
        local_mcp_granted: true,
      },
      { fetchImpl },
    ),
  ).rejects.toBe(error);
  expect(error.message).toBe("original refusal");
});

test("a refused redirect destination is not misidentified as the configured Docker host", async () => {
  const url = "http://host.docker.internal:8931";
  const error = Object.assign(new Error("redirect refusal"), { code: "ECONNREFUSED" });
  let requests = 0;
  const fetchImpl = Object.assign(
    async () => {
      if (++requests === 1)
        return new Response(null, { status: 302, headers: { location: "https://93.184.216.34/" } });
      throw error;
    },
    { preconnect: () => {} },
  );
  await expect(
    fetchWithEgressGuard(
      url,
      {},
      {
        mode: "strict",
        local_mcp: { origin: url },
        local_mcp_granted: true,
      },
      { fetchImpl, lookupImpl: async () => [{ address: "172.17.0.1", family: 4 }] },
    ),
  ).rejects.toBe(error);
  expect(requests).toBe(2);
  expect(error.message).toBe("redirect refusal");
});
