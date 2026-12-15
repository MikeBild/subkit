export interface BrowserSession {
  cookie: string;
  csrf: string;
}

interface ApprovalRule {
  class?: string;
  area: string;
  connector_id: string | null;
  operation: string | null;
  mode: "ask" | "allow";
}

interface WorkspaceApprovals {
  tenant_id: string;
  revision: number;
  rules: ApprovalRule[];
}

const WORKSPACE_EGRESS_ALLOW: ApprovalRule = {
  class: "egress",
  area: "workspace",
  connector_id: null,
  operation: null,
  mode: "allow",
};

function workspaceEgress(rule: ApprovalRule): boolean {
  return (
    (rule.class ?? "egress") === "egress" &&
    rule.area === "workspace" &&
    !rule.connector_id &&
    !rule.operation
  );
}

async function keyRequest<T>(
  baseUrl: string,
  apiKey: string,
  path: string,
  init: { method?: string; body?: unknown; status?: number } = {},
): Promise<T> {
  const response = await fetch(new URL(path, baseUrl), {
    method: init.method ?? "GET",
    headers: {
      authorization: `Bearer ${apiKey}`,
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (response.status !== (init.status ?? 200))
    throw new Error(`${init.method ?? "GET"} ${path}: HTTP ${response.status}`);
  return (await response.json().catch(() => null)) as T;
}

export async function apiKeySession(baseUrl: string, apiKey: string): Promise<BrowserSession> {
  const chooser = await fetch(new URL("/v1/identity/login/start?redirect_to=/cockpit", baseUrl), {
    headers: { accept: "text/html" },
    redirect: "manual",
  });
  const html = await chooser.text();
  const link = html.match(/<a\b[^>]*data-testid="auth-provider-api-key"[^>]*>/)?.[0];
  const href = link?.match(/href="([^"]+)"/)?.[1];
  if (!href) throw new Error(`API-key sign-in is not offered: HTTP ${chooser.status}`);
  const choice = new URL(href.replaceAll("&amp;", "&"), baseUrl).searchParams;
  const signIn = await fetch(new URL("/v1/identity/login/start", baseUrl), {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      provider: choice.get("provider") ?? "",
      login_state: choice.get("login_state") ?? "",
      api_key: apiKey,
    }),
  });
  const cookie = signIn.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  if (signIn.status !== 302 || !cookie)
    throw new Error(`API-key sign-in failed: HTTP ${signIn.status}`);
  const bootstrap = await fetch(new URL("/v1/cockpit/bootstrap", baseUrl), {
    headers: { cookie },
  });
  const body = (await bootstrap.json().catch(() => null)) as { csrf_token?: string } | null;
  if (bootstrap.status !== 200 || !body?.csrf_token)
    throw new Error(`Cockpit bootstrap failed: HTTP ${bootstrap.status}`);
  return { cookie, csrf: body.csrf_token };
}

async function allowWithSession(baseUrl: string, session: BrowserSession): Promise<void> {
  const url = new URL("/v1/workspace/approval-rules", baseUrl);
  const read = await fetch(url, { headers: { cookie: session.cookie } });
  if (read.status !== 200) throw new Error(`GET /v1/workspace/approval-rules: HTTP ${read.status}`);
  const current = (await read.json()) as WorkspaceApprovals;
  if (current.rules.some((rule) => workspaceEgress(rule) && rule.mode === "allow")) return;
  const saved = await fetch(url, {
    method: "PUT",
    headers: {
      cookie: session.cookie,
      "x-subkit-csrf": session.csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      expected_tenant_id: current.tenant_id,
      revision: current.revision,
      rules: [...current.rules.filter((rule) => !workspaceEgress(rule)), WORKSPACE_EGRESS_ALLOW],
      adopt: [],
    }),
  });
  if (saved.status !== 200)
    throw new Error(
      `PUT /v1/workspace/approval-rules: HTTP ${saved.status} ${(await saved.text()).slice(0, 300)}`,
    );
}

export async function allowWorkspaceEgress(baseUrl: string, apiKey: string): Promise<void> {
  const caller = await keyRequest<{ kind: string }>(baseUrl, apiKey, "/v1/identity/whoami");
  if (caller.kind === "user") {
    await allowWithSession(baseUrl, await apiKeySession(baseUrl, apiKey));
    return;
  }
  const users = await keyRequest<{ items: { id: string; role: string | null; status: string }[] }>(
    baseUrl,
    apiKey,
    "/v1/identity/users",
  );
  const admins = users.items.filter((user) => user.role === "admin");
  const owner = admins.find((user) => user.status === "active") ?? admins[0];
  if (!owner) throw new Error("No workspace administrator can sign in to change Egress");
  const issued = await keyRequest<{ id: string; plaintext_key: string }>(
    baseUrl,
    apiKey,
    "/v1/identity/api-keys",
    {
      method: "POST",
      status: 201,
      body: {
        owner_kind: "user",
        owner_id: owner.id,
        name: "Workspace Egress setup",
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      },
    },
  );
  try {
    await allowWithSession(baseUrl, await apiKeySession(baseUrl, issued.plaintext_key));
  } finally {
    await fetch(new URL(`/v1/identity/api-keys/${issued.id}`, baseUrl), {
      method: "DELETE",
      headers: { authorization: `Bearer ${apiKey}` },
    });
  }
}
