const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function jobDatabaseUrl(base: string | undefined, name: string): string | null {
  if (!base) return null;
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return null;
  }
  if (!/^postgres(ql)?:$/.test(url.protocol) || !LOOPBACK.has(url.hostname)) return null;
  url.pathname = `/${name}`;
  return url.toString();
}

export function prependPath(dir: string, path: string | undefined): string {
  return path ? `${dir}:${path}` : dir;
}
