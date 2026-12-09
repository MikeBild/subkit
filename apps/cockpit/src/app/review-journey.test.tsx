import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import { type Journey, journeys, mount } from "./journey-fixtures";
import {
  attentionItem,
  attentionWith,
  BASE_PERMISSIONS,
  WORKFLOW,
  workflow,
} from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const REVIEW = `workflow:${WORKFLOW}`;

const reviewAttention = attentionWith([
  attentionItem({
    id: REVIEW,
    kind: "workflow",
    subject: { kind: "workflow", id: WORKFLOW, name: workflow.name },
    reason: "patch_proposed",
    counts: { patches: 1 },
    actions: [
      {
        verb: "review",
        href: `/cockpit/intake?review=${REVIEW}`,
        primary: true,
        permission: "workflow:read",
      },
    ],
  }),
]);

const reviewParam = (app: Journey) =>
  new URLSearchParams(app.dom.window.location.search).get("review");

async function oldLinkOpensInbox(locale: Locale) {
  const app = await mount(`/?review=${REVIEW}`, {
    locale,
    permissions: BASE_PERMISSIONS,
    attention: reviewAttention,
  });
  app.at("/intake");
  expect(reviewParam(app)).toBe(REVIEW);
  expect(app.find("inbox-page")).not.toBeNull();
  expect(app.find("attention-review")).not.toBeNull();
  expect(app.find("attention-review-workflow")?.textContent).toBe(workflow.name);
  expect(app.find("attention-review-empty")?.textContent).toContain(
    app.t("ibx.review.nothingOpen"),
  );
  expect(app.missingKeys()).toEqual([]);
  await app.click("attention-review-close");
  app.at("/intake");
  expect(reviewParam(app)).toBeNull();
  expect(app.find("attention-review")).toBeNull();
}

isolated("Review (de) › an old start-page review link opens the review sheet in the inbox", () =>
  oldLinkOpensInbox("de"),
);

isolated("Review (en) › an old start-page review link opens the review sheet in the inbox", () =>
  oldLinkOpensInbox("en"),
);

isolated("Review › the inbox entry opens the same review sheet", async () => {
  const app = await mount("/intake", {
    permissions: BASE_PERMISSIONS,
    attention: reviewAttention,
  });
  expect(app.find("attention-review")).toBeNull();
  await app.clickText(app.t("overview.action.review"));
  app.at("/intake");
  expect(reviewParam(app)).toBe(REVIEW);
  expect(app.find("attention-review")).not.toBeNull();
});

isolated("Review › a reader without the inbox still gets the review sheet", async () => {
  const app = await mount(`/?review=${REVIEW}`, {
    permissions: ["workflow:read"],
    attention: reviewAttention,
  });
  app.at("/intake");
  expect(app.find("inbox-page")).toBeNull();
  expect(app.find("attention-review")).not.toBeNull();
  expect(app.find("attention-review-not-permitted")).toBeNull();
});
