import { normalizeFeed } from "./feed-core.ts";
import { xml } from "./xml.ts";

export const feed = Object.freeze({
  parse: (source: string) => normalizeFeed(xml.parse(source)),
});
