import { normalizeFeed } from "../feed-core.ts";

Object.defineProperty(globalThis, "__sk_tool_value__", {
  value: Object.freeze({ parse: (source: string) => normalizeFeed(sk.xml.parse(source)) }),
  configurable: true,
});
