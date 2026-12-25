import { describe, expect, test } from "bun:test";
import { runJsInCurrentProcess } from "../../runtime.ts";

const parse = async (input: string) =>
  (
    await runJsInCurrentProcess({
      code: "return sk.feed.parse(input);",
      clock: { now_ms: 0, seed: "feed" },
      input,
    })
  ).output;

describe("AC-4: built-in feed parsing", () => {
  test("RSS preserves text, CDATA, stable IDs and dates", async () => {
    expect(
      await parse(`<rss version="2.0"><channel><title>News</title>
      <item><title>001 &amp; news</title><link>https://example.com/1</link>
      <pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate><description><![CDATA[<p>Offer</p>]]></description><guid>001</guid></item>
      <item><title>Second</title><link>https://example.com/2</link><pubDate>invalid</pubDate></item>
      </channel></rss>`),
    ).toEqual([
      {
        title: "001 & news",
        link: "https://example.com/1",
        published_at: "2026-12-01T09:00:00.000Z",
        summary: "<p>Offer</p>",
        id: "001",
      },
      {
        title: "Second",
        link: "https://example.com/2",
        published_at: null,
        summary: "",
        id: "https://example.com/2",
      },
    ]);
  });
  test("Atom selects alternate links, published over updated, and content fallback", async () => {
    expect(
      await parse(`<atom:feed xmlns:atom="http://www.w3.org/2005/Atom"><atom:entry>
      <atom:title>Offer</atom:title><atom:id>urn:offer:1</atom:id>
      <atom:link rel="self" href="https://example.com/api/1"/><atom:link rel="alternate" href="https://example.com/1"/>
      <atom:published>2026-12-01T10:00:00+01:00</atom:published><atom:updated>2026-12-02T00:00:00Z</atom:updated>
      <atom:content>Details</atom:content></atom:entry></atom:feed>`),
    ).toEqual([
      {
        title: "Offer",
        link: "https://example.com/1",
        published_at: "2026-12-01T09:00:00.000Z",
        summary: "Details",
        id: "urn:offer:1",
      },
    ]);
  });
  test("empty feeds and entries without dates are normal", async () => {
    expect(await parse('<feed xmlns="http://www.w3.org/2005/Atom"/>')).toEqual([]);
    expect(await parse('<rss version="2.0"><channel/></rss>')).toEqual([]);
    expect(await parse("<feed><entry><title>Only title</title></entry></feed>")).toEqual([
      { title: "Only title", link: "", published_at: null, summary: "", id: "" },
    ]);
  });
  test("malformed, non-feed, entity declarations and oversized input are rejected", async () => {
    for (const source of ["<rss>", "<html/>", "<!DOCTYPE rss><rss/>", "x".repeat(1_048_577)]) {
      await expect(parse(source)).rejects.toThrow();
    }
  });
});
