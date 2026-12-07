import { expect, test } from "bun:test";
import {
  ApiError,
  CollectionInputError,
  collectionErrorMessage,
  collectionFailure,
  IntakeApi,
} from "./api.ts";
import { createDraft } from "./clipper.ts";
import { intakeSubmission } from "./intake.ts";
import { copy, offersHelp } from "./ui.ts";

test("category lookup retains its error code", async () => {
  const originalFetch = globalThis.fetch;
  let request: Request | undefined;
  Object.assign(globalThis, {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      request = new Request(input, init);
      return Response.json(
        { code: "request_conflict", message: "already exists" },
        { status: 409 },
      );
    },
  });
  try {
    await expect(
      new IntakeApi("https://engine.example/prefix", "key").categories(),
    ).rejects.toMatchObject({
      status: 409,
      code: "request_conflict",
    });
    expect(request?.url).toBe("https://engine.example/prefix/v1/categories");
  } finally {
    Object.assign(globalThis, { fetch: originalFetch });
  }
});

test("category payload keeps original capture separate from title edits and notes", () => {
  const draft = createDraft(
    {
      title: "Original",
      sourceUrl: "https://example.test/page",
      capturedAt: "2020-01-01T00:00:00Z",
      author: "Source author",
    },
    "Original text",
    "https://engine.example",
  );
  draft.metadata = {
    ...draft.metadata,
    title: "My title",
    sourceUrl: "https://example.test/edited",
  };
  draft.body = "Edited extract";
  draft.note = "Useful idea";
  draft.category = "research";
  const submitted = intakeSubmission(draft, "request");
  expect(submitted.title).toBe("My title");
  expect(submitted.body).toBe("Edited extract");
  expect(submitted.note).toBe("Useful idea");
  expect(submitted.source_url).toBe("https://example.test/page");
  expect(submitted.original_snapshot).toMatchObject({
    title: "Original",
    body: "Original text",
    source_author: "Source author",
    origin: "capture",
  });
  expect(submitted.category).toBe("research");
});

test("restored drafts never claim to be a verified original page capture", () => {
  const draft = createDraft(
    {
      title: "Edited before update",
      sourceUrl: "https://example.test",
      capturedAt: "2020-01-01T00:00:00Z",
    },
    "Edited draft",
    "https://engine.example",
  );
  delete draft.originalCapture;
  expect(intakeSubmission(draft, "request").original_snapshot.origin).toBe("restored_draft");
});

test("local collection validation shows its own message instead of a connection failure", () => {
  const text = copy.en;
  const message = collectionErrorMessage(new CollectionInputError(text.categoryRequired), text);
  expect(message).toBe("Enter a valid category.");
  expect(message).not.toBe(text.connectionFailed);
  expect(offersHelp(text, message)).toBe(false);
});

test("collection failures keep their api and network mappings", () => {
  const text = copy.en;
  const apiFailure = (status: number) => new ApiError(status, undefined, "trace-1", "failed");
  expect(collectionErrorMessage(apiFailure(401), text)).toBe(text.invalidApiKey);
  expect(collectionErrorMessage(apiFailure(403), text)).toBe(text.missingIntakeWritePermission);
  expect(collectionErrorMessage(apiFailure(409), text)).toBe(text.duplicate);
  expect(collectionErrorMessage(apiFailure(422), text)).toBe(text.collectionRejected);
  expect(collectionErrorMessage(apiFailure(500), text)).toBe(
    `${text.apiResponseFailed} failed (HTTP 500, Trace: trace-1)`,
  );
  expect(collectionErrorMessage(new TypeError("Failed to fetch"), text)).toBe(
    text.connectionFailed,
  );
});

test("a refusal the engine explains shows its reason and next step instead of a pending save", () => {
  const text = copy.de;
  const refusal = new ApiError(
    409,
    "ai_access_missing",
    "trace-2",
    "The assigned AI connection does not support embeddings.",
    "open Settings → AI & models in the Cockpit, check the provider selection and key, then retry",
  );
  const failure = collectionFailure(refusal, text);
  expect(failure.message).toContain("The assigned AI connection does not support embeddings.");
  expect(failure.message).toContain("open Settings → AI & models");
  expect(failure.message).toContain("HTTP 409");
  expect(failure.message).not.toBe(text.retryPending);
  expect(failure.message).not.toBe(text.duplicate);
  expect(failure.keepAttempt).toBe(false);
});

test("a server failure keeps the attempt and still names what the engine said", () => {
  const text = copy.en;
  const failure = collectionFailure(
    new ApiError(503, "engine_busy", "trace-3", "The engine is restarting."),
    text,
  );
  expect(failure.keepAttempt).toBe(true);
  expect(failure.message).toContain("The engine is restarting.");
});

test("a lost connection keeps the attempt and asks to retry", () => {
  const text = copy.en;
  const failure = collectionFailure(new TypeError("Failed to fetch"), text);
  expect(failure).toEqual({ message: text.retryPending, keepAttempt: true });
});

test("the engine hint reaches the error the clipper raises", async () => {
  const originalFetch = globalThis.fetch;
  Object.assign(globalThis, {
    fetch: async () =>
      Response.json(
        { code: "ai_access_missing", message: "No embeddings.", hint: "assign a model" },
        { status: 409 },
      ),
  });
  try {
    await expect(new IntakeApi("https://engine.example", "key").categories()).rejects.toMatchObject(
      { status: 409, code: "ai_access_missing", hint: "assign a model" },
    );
  } finally {
    Object.assign(globalThis, { fetch: originalFetch });
  }
});
