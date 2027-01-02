import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chromium, type Response as PageResponse } from "playwright";

const { recordJson } = await import(new URL("../lib/page-responses.mjs", import.meta.url).href);

const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });

test("bug #1799: an unfinished request of the page being left never ends the recording", async () => {
  const opened = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname, search } = new URL(request.url);
      if (pathname === "/start") return html("<script>fetch('/items?limit=20')</script>");
      if (pathname === "/library") {
        opened.resolve();
        // The start page still receives its answer while the next page loads.
        await Promise.race([answered.promise, Bun.sleep(500)]);
        return html(
          "<script>fetch('/items?limit=100').then(r=>r.json()).then(()=>document.title='ready')</script>",
        );
      }
      if (pathname !== "/items") return new Response(null, { status: 204 });
      if (search === "?limit=100") return Response.json({ total: 1 });
      await opened.promise;
      return new Response(
        new ReadableStream({
          start: (stream) => stream.enqueue(new TextEncoder().encode('{"total":')),
        }),
        { headers: { "content-type": "application/json" } },
      );
    },
  });
  const browser = await chromium.launch({
    executablePath: existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.on("response", (response) => {
      if (response.url().endsWith("?limit=20")) answered.resolve();
    });
    await Promise.all([
      page.waitForRequest((request) => request.url().endsWith("?limit=20")),
      page.goto(`${server.url.origin}/start`),
    ]);
    const answers: { response: PageResponse; body: Promise<unknown> }[] = await recordJson(
      page,
      (response: PageResponse) => new URL(response.url()).pathname === "/items",
    );
    await page.goto(`${server.url.origin}/library`);
    await page.waitForFunction(() => document.title === "ready");
    const settled = await Promise.allSettled(answers.map(({ body }) => body));
    expect(settled).toEqual([{ status: "fulfilled", value: { total: 1 } }]);
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 30_000);
