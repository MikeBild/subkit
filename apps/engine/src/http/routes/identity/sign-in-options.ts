export type SignInMethodKind = "oidc" | "password" | "passkey" | "api_key";

export type SignInPurpose =
  | { kind: "default" }
  | { kind: "mcp_client"; clientName: string | null }
  | { kind: "desktop" }
  | { kind: "installation" };

export interface SignInProviderFact {
  id: string;
  protocol: "oidc" | "api_key";
  label: string;
}

export interface SignInFacts {
  providers: readonly SignInProviderFact[];
  local: { password: boolean; passkey: boolean } | null;
  hosted: boolean;
  purpose: SignInPurpose;
}

export interface SignInOption {
  kind: SignInMethodKind;
  providerId: string;
  displayName: string | null;
  primary: boolean;
}

export interface SignInPlan {
  options: SignInOption[];
  purpose: SignInPurpose;
}

export const LOCAL_SIGN_IN_PROVIDER_ID = "subkit";

function localKind(facts: SignInFacts): "password" | "passkey" | null {
  if (!facts.local) return null;
  if (facts.local.password && !facts.hosted) return "password";
  return facts.local.passkey ? "passkey" : null;
}

export function planSignIn(facts: SignInFacts): SignInPlan {
  const installation = facts.purpose.kind === "installation";
  const oidc = facts.providers.filter((provider) => provider.protocol === "oidc");
  const apiKeys = installation
    ? []
    : facts.providers.filter((provider) => provider.protocol === "api_key");
  const local = installation ? null : localKind(facts);
  const named = oidc.length > 1;
  const ordered: Omit<SignInOption, "primary">[] = [
    ...oidc.map((provider) => ({
      kind: "oidc" as const,
      providerId: provider.id,
      displayName: named ? provider.label.trim() || null : null,
    })),
    ...(local ? [{ kind: local, providerId: LOCAL_SIGN_IN_PROVIDER_ID, displayName: null }] : []),
    ...apiKeys.map((provider) => ({
      kind: "api_key" as const,
      providerId: provider.id,
      displayName: null,
    })),
  ];
  return {
    options: ordered.map((option, index) => ({ ...option, primary: index === 0 })),
    purpose: facts.purpose,
  };
}

const MAX_CLIENT_NAME = 80;

export function signInPurpose(input: {
  redirectTo: string | null;
  installationId: string | undefined;
  publicBaseUrl: string;
  desktopConfirmPath: string;
}): { kind: "default" | "desktop" | "installation" } | { kind: "mcp_client"; clientId: string } {
  if (input.installationId) return { kind: "installation" };
  if (!input.redirectTo) return { kind: "default" };
  let target: URL;
  try {
    target = new URL(input.redirectTo, input.publicBaseUrl || "http://localhost");
  } catch {
    return { kind: "default" };
  }
  if (target.pathname === input.desktopConfirmPath) return { kind: "desktop" };
  const clientId = target.searchParams.get("client_id");
  if (target.pathname === "/v1/oauth/authorize" && clientId)
    return { kind: "mcp_client", clientId };
  return { kind: "default" };
}

export function shownClientName(raw: string | null | undefined): string | null {
  const name = raw?.replace(/\s+/g, " ").trim();
  if (!name) return null;
  return name.length > MAX_CLIENT_NAME ? `${name.slice(0, MAX_CLIENT_NAME - 1)}…` : name;
}
