import { runningInContainer } from "./stdio-host.ts";

const CONNECTION_REFUSED_RE = /ECONNREFUSED|connection refused|unable to connect|connect failed/i;

export function containerLoopbackHint(
  local_class: string | null,
  target: string,
  detail: string,
): string | null {
  if (!CONNECTION_REFUSED_RE.test(detail)) return null;
  if (local_class !== "loopback" || !runningInContainer()) return null;
  if (!URL.canParse(target))
    return "Here, localhost points to the SubKit container. If the server runs on your computer, try host.docker.internal";
  const url = new URL(target);
  url.hostname = "host.docker.internal";
  return `Here, localhost points to the SubKit container. If the server runs on your computer, try ${url.toString()}`;
}

export function withContainerLoopbackHint(
  local_class: string | null,
  target: string,
  detail: string,
): string {
  const hint = containerLoopbackHint(local_class, target, detail);
  return hint ? `${detail} — ${hint}` : detail;
}
