import { readFile } from "node:fs/promises";

export const CLIPPER_EXTENSION_ID = "odefbnmjeehgfbanpaajiaocliccldma";

export const STORE_SECRETS = [
  "CHROME_WEB_STORE_CLIENT_ID",
  "CHROME_WEB_STORE_CLIENT_SECRET",
  "CHROME_WEB_STORE_REFRESH_TOKEN",
  "CHROME_WEB_STORE_PUBLISHER_ID",
] as const;

export interface StoreCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  publisherId: string;
  extensionId: string;
}

export type UploadState = "SUCCEEDED" | "IN_PROGRESS" | "FAILED" | "NOT_FOUND" | "UNKNOWN";

export interface RevisionStatus {
  state?: unknown;
  distributionChannels?: unknown;
}

export interface StoreStatus {
  lastAsyncUploadState?: unknown;
  submittedItemRevisionStatus?: RevisionStatus;
  publishedItemRevisionStatus?: RevisionStatus;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://chromewebstore.googleapis.com";

export function storeCredentials(
  env: Readonly<Record<string, string | undefined>>,
): StoreCredentials | null {
  const values = STORE_SECRETS.map((name) => env[name]?.trim() ?? "");
  const missing = STORE_SECRETS.filter((_, index) => !values[index]);
  if (missing.length === STORE_SECRETS.length) return null;
  if (missing.length > 0)
    throw new Error(`Chrome Web Store secrets missing: ${missing.join(", ")}`);
  const [clientId = "", clientSecret = "", refreshToken = "", publisherId = ""] = values;
  return { clientId, clientSecret, refreshToken, publisherId, extensionId: CLIPPER_EXTENSION_ID };
}

export function storeUrls(credentials: StoreCredentials) {
  const item = `publishers/${encodeURIComponent(credentials.publisherId)}/items/${encodeURIComponent(credentials.extensionId)}`;
  return {
    token: TOKEN_URL,
    upload: `${API}/upload/v2/${item}:upload`,
    status: `${API}/v2/${item}:fetchStatus`,
    publish: `${API}/v2/${item}:publish`,
  };
}

export function tokenRequestBody(credentials: StoreCredentials): URLSearchParams {
  return new URLSearchParams({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    refresh_token: credentials.refreshToken,
    grant_type: "refresh_token",
  });
}

export function uploadState(value: unknown): UploadState {
  return value === "SUCCEEDED" ||
    value === "IN_PROGRESS" ||
    value === "FAILED" ||
    value === "NOT_FOUND"
    ? value
    : "UNKNOWN";
}

export interface PublishDeps {
  fetch(url: string, init: RequestInit): Promise<Response>;
  wait(ms: number): Promise<void>;
  log(line: string): void;
}

function failureDetail(body: Record<string, unknown>): string {
  const error = body.error;
  if (!error || typeof error !== "object") return "";
  const { message, details } = error as Record<string, unknown>;
  const messages = typeof message === "string" ? [message] : [];
  for (const detail of Array.isArray(details) ? details : []) {
    const violations = detail?.violations ?? detail?.fieldViolations;
    for (const violation of Array.isArray(violations) ? violations : []) {
      if (typeof violation?.description === "string") messages.push(violation.description);
    }
  }
  return messages.length ? `: ${messages.join(" / ").slice(0, 900)}` : "";
}

async function json(response: Response, step: string): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok)
    throw new Error(
      `Chrome Web Store ${step} failed with HTTP ${response.status}${failureDetail(body)}`,
    );
  return body;
}

async function accessToken(
  credentials: StoreCredentials,
  deps: PublishDeps,
  urls: ReturnType<typeof storeUrls>,
) {
  const token = await json(
    await deps.fetch(urls.token, { method: "POST", body: tokenRequestBody(credentials) }),
    "token exchange",
  );
  if (typeof token.access_token !== "string") {
    throw new Error("Chrome Web Store token exchange returned no access token");
  }
  return token.access_token;
}

function distributionVersions(revision: RevisionStatus | undefined): string[] {
  if (!Array.isArray(revision?.distributionChannels)) return [];
  return revision.distributionChannels.flatMap((channel) => {
    if (!channel || typeof channel !== "object") return [];
    const version = (channel as Record<string, unknown>).crxVersion;
    return typeof version === "string" ? [version] : [];
  });
}

function revisionDescription(revision: RevisionStatus | undefined): string {
  const state = typeof revision?.state === "string" ? revision.state : "UNKNOWN";
  const versions = distributionVersions(revision);
  return `${state} (${versions.length > 0 ? versions.join(", ") : "no package version"})`;
}

function checkedRevision(
  revision: RevisionStatus | undefined,
  expectedVersion: string,
  kind: "submitted" | "published",
): "PENDING_REVIEW" | "STAGED" | "PUBLISHED" | null {
  if (!revision) return null;
  const versions = distributionVersions(revision);
  if (!versions.includes(expectedVersion)) {
    throw new Error(
      `Chrome Web Store ${kind} revision does not contain ${expectedVersion}: ${revisionDescription(revision)}`,
    );
  }
  if (
    revision.state === "PENDING_REVIEW" ||
    revision.state === "STAGED" ||
    revision.state === "PUBLISHED"
  ) {
    return revision.state;
  }
  throw new Error(`Chrome Web Store ${kind} revision is ${revisionDescription(revision)}`);
}

async function fetchStatus(
  credentials: StoreCredentials,
  deps: PublishDeps,
  token: string,
): Promise<StoreStatus> {
  const { status } = storeUrls(credentials);
  return (await json(
    await deps.fetch(status, { method: "GET", headers: { Authorization: `Bearer ${token}` } }),
    "status",
  )) as StoreStatus;
}

function describeStatus(
  status: StoreStatus,
  expectedVersion: string,
): "ready" | "submitted" | "published" | "unreported" {
  const submitted = checkedRevision(
    status.submittedItemRevisionStatus,
    expectedVersion,
    "submitted",
  );
  if (submitted) return "submitted";
  const upload = uploadState(status.lastAsyncUploadState);
  const published = status.publishedItemRevisionStatus;
  if (published && distributionVersions(published).includes(expectedVersion)) {
    const state = checkedRevision(published, expectedVersion, "published");
    if (state) return "published";
  }
  if (upload === "SUCCEEDED") return "ready";
  if (status.lastAsyncUploadState === undefined) return "unreported";
  if (published) {
    throw new Error(
      `Chrome Web Store published revision does not contain ${expectedVersion}: ${revisionDescription(published)}`,
    );
  }
  throw new Error(`Chrome Web Store has no ready upload for ${expectedVersion} (${upload})`);
}

function logStatus(deps: PublishDeps, status: StoreStatus): void {
  deps.log(
    `Chrome Web Store: upload ${uploadState(status.lastAsyncUploadState)}; submitted ${revisionDescription(status.submittedItemRevisionStatus)}; published ${revisionDescription(status.publishedItemRevisionStatus)}`,
  );
}

export async function publishToStore(
  credentials: StoreCredentials,
  archive: Uint8Array,
  deps: PublishDeps,
  polls = 30,
): Promise<void> {
  const urls = storeUrls(credentials);
  const token = await accessToken(credentials, deps, urls);
  const headers = { Authorization: `Bearer ${token}` };
  const uploaded = await json(
    await deps.fetch(urls.upload, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/zip" },
      body: archive,
    }),
    "upload",
  );
  let state = uploadState(uploaded.uploadState);
  for (let attempt = 0; state === "IN_PROGRESS" && attempt < polls; attempt += 1) {
    await deps.wait(10_000);
    const status = await json(await deps.fetch(urls.status, { method: "GET", headers }), "status");
    state = uploadState(status.lastAsyncUploadState);
  }
  if (state !== "SUCCEEDED") throw new Error(`Chrome Web Store upload ended as ${state}`);
  deps.log("Chrome Web Store: upload succeeded");
  await json(await deps.fetch(urls.publish, { method: "POST", headers }), "publish");
  deps.log("Chrome Web Store: submitted for review");
}

export async function submitExistingUpload(
  credentials: StoreCredentials,
  deps: PublishDeps,
  expectedVersion: string,
): Promise<void> {
  const urls = storeUrls(credentials);
  const token = await accessToken(credentials, deps, urls);
  const beforeStatus = await fetchStatus(credentials, deps, token);
  logStatus(deps, beforeStatus);
  const before = describeStatus(beforeStatus, expectedVersion);
  if (before === "published" || before === "submitted") {
    deps.log(`Chrome Web Store: ${before} ${expectedVersion}`);
    return;
  }
  await json(
    await deps.fetch(urls.publish, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }),
    "publish",
  );
  deps.log("Chrome Web Store: submitted for review");
  const afterStatus = await fetchStatus(credentials, deps, token);
  logStatus(deps, afterStatus);
  const after = describeStatus(afterStatus, expectedVersion);
  if (after !== "published" && after !== "submitted")
    throw new Error(`Chrome Web Store did not create a submission for ${expectedVersion}`);
  deps.log(`Chrome Web Store: ${after} ${expectedVersion}`);
}

export async function inspectExistingUpload(
  credentials: StoreCredentials,
  deps: PublishDeps,
  expectedVersion: string,
): Promise<void> {
  const urls = storeUrls(credentials);
  const status = await fetchStatus(credentials, deps, await accessToken(credentials, deps, urls));
  logStatus(deps, status);
  const state = describeStatus(status, expectedVersion);
  deps.log(`Chrome Web Store: ${state} ${expectedVersion}`);
}

if (import.meta.main) {
  const [action, versionFlag, expectedVersion] = process.argv.slice(2);
  const archivePath = action;
  if (!archivePath)
    throw new Error(
      "usage: bun scripts/publish-clipper-store.ts <clipper.zip> | --status --version <version> | --submit-existing-upload --version <version>",
    );
  const credentials = storeCredentials(process.env);
  if (!credentials) {
    process.stdout.write("Chrome Web Store: no secrets configured, skipped\n");
  } else {
    const deps = {
      fetch: (url, init) => fetch(url, init),
      wait: (ms) => Bun.sleep(ms),
      log: (line) => process.stdout.write(`${line}\n`),
    };
    if (archivePath === "--status") {
      if (versionFlag !== "--version" || !expectedVersion)
        throw new Error("--status requires --version");
      await inspectExistingUpload(credentials, deps, expectedVersion);
    } else if (archivePath === "--submit-existing-upload") {
      if (versionFlag !== "--version" || !expectedVersion)
        throw new Error("--submit-existing-upload requires --version");
      await submitExistingUpload(credentials, deps, expectedVersion);
    } else await publishToStore(credentials, new Uint8Array(await readFile(archivePath)), deps);
  }
}
