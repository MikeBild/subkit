import { feed } from "../../../sandboxes/index.ts";
import type { RequestStep } from "../../../workflows/index.ts";
import { RequestError } from "./errors.ts";

export function parseFeedResponse(step: RequestStep, body: unknown, status: number): unknown {
  if (!("response_format" in step) || step.response_format !== "feed" || status >= 400) return body;
  try {
    if (typeof body !== "string") throw new Error("Expected feed text");
    return feed.parse(body);
  } catch {
    throw new RequestError(
      "Could not parse the feed. Check that the URL returns valid RSS 2.0 or Atom within the 1,048,576-character text limit.",
      "request_invalid",
    );
  }
}
