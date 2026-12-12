import { createHmac } from "node:crypto";

export function computeSlackSignature(
  signingSecret: string,
  timestamp: string,
  body: string,
): string {
  return `v0=${createHmac("sha256", signingSecret).update(`v0:${timestamp}:${body}`).digest("hex")}`;
}

export function slackHeaders(
  signingSecret: string,
  body: string,
  contentType: string,
  at = Date.now(),
) {
  const timestamp = String(Math.floor(at / 1000));
  return {
    "content-type": contentType,
    "x-slack-request-timestamp": timestamp,
    "x-slack-signature": computeSlackSignature(signingSecret, timestamp, body),
  };
}
