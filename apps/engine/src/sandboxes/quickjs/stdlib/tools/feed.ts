import { type XmlNode, xml } from "./xml.ts";

export type FeedItem = {
  title: string;
  link: string;
  published_at: string | null;
  summary: string;
  id: string;
};

const localName = (node: XmlNode): string => node.name.split(":").at(-1) ?? node.name;
const children = (node: XmlNode, tag: string): XmlNode[] =>
  node.children.filter(
    (child): child is XmlNode => typeof child !== "string" && localName(child) === tag,
  );
const content = (node: XmlNode): string =>
  node.children.map((child) => (typeof child === "string" ? child : content(child))).join("");
const field = (node: XmlNode, tag: string): string => {
  const child = children(node, tag)[0];
  return child ? content(child).trim() : "";
};

function date(value: string): string | null {
  if (!value) return null;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}

export const feed = Object.freeze({
  parse(source: string): FeedItem[] {
    const root = xml.parse(source);
    const kind = localName(root);
    const channel = children(root, "channel")[0];
    if (kind !== "feed" && (kind !== "rss" || !channel))
      throw new Error("FEED_INVALID: expected RSS 2.0 or Atom feed");
    const atom = kind === "feed";
    return children(atom ? root : channel!, atom ? "entry" : "item").map((item) => {
      const link = atom
        ? (children(item, "link").find(
            (node) => !node.attributes.rel || node.attributes.rel === "alternate",
          )?.attributes.href ?? "")
        : field(item, "link");
      return {
        title: field(item, "title"),
        link,
        published_at: date(
          atom ? field(item, "published") || field(item, "updated") : field(item, "pubDate"),
        ),
        summary: atom
          ? field(item, "summary") || field(item, "content")
          : field(item, "description"),
        id: field(item, atom ? "id" : "guid") || link,
      };
    });
  },
});
