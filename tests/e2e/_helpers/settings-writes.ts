import type { Page } from "playwright";

export function recordSettingsWrites(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && /^\/v1\/(?:admin\/)?settings(?:\/|$)/.test(path))
      paths.push(path);
  });
  return paths;
}
