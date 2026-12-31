import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { MAX_INLINE_BYTES, parseFileIdOrThrow } from "../../api/files-schemas.ts";
import {
  apiKeys,
  auditLog,
  chatComposerAttachments,
  conversations,
  fileLinks,
  files,
  users,
} from "../../db/schema/index.ts";
import { findRetainedFileReferences } from "../../files/reference-protection.ts";
import { storageKey } from "../../files/resolver.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { getObjectStore } from "../../storage/object-store.ts";
import { createDeterministicHexFactory } from "../../test-helpers/determinism/ids.ts";
import { createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let conversation_id = "";
let otherKey = "";
let accountKey = "";
const nextKeyHex = createDeterministicHexFactory(0xc0e0);

function keyRow(plaintext: string) {
  return {
    prefix: plaintext.slice(0, 12),
    token_sha256: createHash("sha256").update(plaintext).digest("hex"),
    scopes: ["*"],
  };
}

beforeAll(async () => {
  srv = await createHttpTestServer("chat-composer");
  const [c] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, status: "active" })
    .returning();
  conversation_id = c!.id;
  const [other] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: "other@composer.test.local",
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning();
  otherKey = `wf_live_${nextKeyHex(24)}`;
  accountKey = `wf_live_${nextKeyHex(24)}`;
  await srv.db.insert(apiKeys).values([
    { tenant_id: srv.tenantId, user_id: other!.id, ...keyRow(otherKey) },
    { tenant_id: srv.tenantId, system_account_id: srv.systemAccountId, ...keyRow(accountKey) },
  ]);
});

afterAll(async () => {
  await srv.cleanup();
});

async function api(method: string, path: string, body?: unknown, key = srv.apiKey) {
  return fetch(`${srv.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function upload(name: string, text: string) {
  return {
    filename: name,
    content_type: "text/plain",
    content_base64: Buffer.from(text, "utf8").toString("base64"),
  };
}

async function storedFileOfSize(name: string, size_bytes: number) {
  const res = await api("POST", "/v1/files/inline", upload(name, `stored elsewhere as ${name}`));
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  await srv.db
    .update(files)
    .set({ size_bytes })
    .where(and(eq(files.tenant_id, srv.tenantId), eq(files.id, parseFileIdOrThrow(id))));
  return id;
}

type Staged = { id: string; file: { id: string; slug: string }; expires_at: string };

describe("chat composer tray", () => {
  test("a staged file waits in the person's composer and only there", async () => {
    const res = await api("POST", "/v1/chat/composer/attachments", upload("notes.txt", "hello"));
    expect(res.status).toBe(201);
    const staged = (await res.json()) as Staged;
    expect(staged.file.slug).toBe("notes");

    const mine = (await (await api("GET", "/v1/chat/composer/attachments")).json()) as {
      items: Staged[];
    };
    expect(mine.items.map((item) => item.id)).toEqual([staged.id]);

    const theirs = (await (
      await api("GET", "/v1/chat/composer/attachments", undefined, otherKey)
    ).json()) as { items: Staged[] };
    expect(theirs.items).toEqual([]);
    expect(
      (await api("DELETE", `/v1/chat/composer/attachments/${staged.id}`, undefined, otherKey))
        .status,
    ).toBe(404);

    const audits = await srv.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, srv.tenantId),
          eq(auditLog.action, "chat.composer_attachment_staged"),
        ),
      );
    expect(audits.length).toBeGreaterThan(0);

    const fileId = staged.file.id.replace(/^fid_/, "");
    const retained = await findRetainedFileReferences(srv.db, [
      { id: fileId, tenant_id: srv.tenantId, slug: null },
    ]);
    expect(retained.has(fileId)).toBe(true);
  });

  test("claiming links the staged files to the conversation and empties the tray", async () => {
    const res = await api("POST", "/v1/chat/composer/attachments/claim", { conversation_id });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { attachments: Array<{ slug: string }> };
    expect(body.attachments.map((a) => a.slug)).toEqual(["notes"]);
    const links = await srv.db
      .select()
      .from(fileLinks)
      .where(
        and(
          eq(fileLinks.tenant_id, srv.tenantId),
          eq(fileLinks.resource_type, "conversation"),
          eq(fileLinks.resource_id, conversation_id),
        ),
      );
    expect(links.map((link) => link.slug)).toContain("notes");
    const after = (await (await api("GET", "/v1/chat/composer/attachments")).json()) as {
      items: Staged[];
    };
    expect(after.items).toEqual([]);
  });

  test("a claim naming a file that is not in the tray changes nothing", async () => {
    const staged = (await (
      await api("POST", "/v1/chat/composer/attachments", upload("keep.txt", "keep me"))
    ).json()) as Staged;
    const res = await api("POST", "/v1/chat/composer/attachments/claim", {
      conversation_id,
      ids: [staged.id, "00000000-0000-4000-8000-0000000000aa"],
    });
    expect(res.status).toBe(404);
    const still = (await (await api("GET", "/v1/chat/composer/attachments")).json()) as {
      items: Staged[];
    };
    expect(still.items.map((item) => item.id)).toEqual([staged.id]);
    expect((await api("DELETE", `/v1/chat/composer/attachments/${staged.id}`)).status).toBe(204);
  });

  test("a claim that cannot link one file links none and keeps the tray", async () => {
    const taken = await api(
      "POST",
      `/v1/conversations/${conversation_id}/attachments`,
      upload("clash.txt", "already in the conversation"),
    );
    expect(taken.status).toBe(201);
    const clash = (await (
      await api("POST", "/v1/chat/composer/attachments", upload("clash.txt", "another file"))
    ).json()) as Staged;
    const fine = (await (
      await api("POST", "/v1/chat/composer/attachments", upload("fine.txt", "would link"))
    ).json()) as Staged;
    const takenFileId = ((await taken.json()) as { id: string }).id.replace(/^fid_/, "");
    await srv.db.insert(fileLinks).values({
      tenant_id: srv.tenantId,
      file_id: takenFileId,
      resource_type: "conversation",
      resource_id: conversation_id,
      slug: clash.file.slug,
      role: "attachment",
    });
    const res = await api("POST", "/v1/chat/composer/attachments/claim", { conversation_id });
    expect(res.status).toBe(400);
    const linked = await srv.db
      .select({ slug: fileLinks.slug })
      .from(fileLinks)
      .where(
        and(
          eq(fileLinks.tenant_id, srv.tenantId),
          eq(fileLinks.resource_type, "conversation"),
          eq(fileLinks.resource_id, conversation_id),
        ),
      );
    expect(linked.map((link) => link.slug)).not.toContain("fine");
    const still = (await (await api("GET", "/v1/chat/composer/attachments")).json()) as {
      items: Staged[];
    };
    expect(still.items.map((item) => item.id).sort()).toEqual([clash.id, fine.id].sort());
    for (const id of [clash.id, fine.id])
      expect((await api("DELETE", `/v1/chat/composer/attachments/${id}`)).status).toBe(204);
  });

  async function conversationsLinkedTo(fileId: string) {
    const rows = await srv.db
      .select({ resource_id: fileLinks.resource_id })
      .from(fileLinks)
      .where(
        and(
          eq(fileLinks.tenant_id, srv.tenantId),
          eq(fileLinks.resource_type, "conversation"),
          eq(fileLinks.file_id, fileId.replace(/^fid_/, "")),
        ),
      );
    return rows.map((row) => row.resource_id);
  }

  for (const variant of ["named", "all"] as const)
    test(`two overlapping claims (${variant}) attach a waiting file to one conversation only`, async () => {
      for (let round = 0; round < 4; round++) {
        const rivals = await srv.db
          .insert(conversations)
          .values([
            { tenant_id: srv.tenantId, status: "active" },
            { tenant_id: srv.tenantId, status: "active" },
          ])
          .returning();
        const staged = (await (
          await api(
            "POST",
            "/v1/chat/composer/attachments",
            upload(`race-${round}.txt`, `${variant} ${round}`),
          )
        ).json()) as Staged;
        const responses = await Promise.all(
          rivals.map((rival) =>
            api("POST", "/v1/chat/composer/attachments/claim", {
              conversation_id: rival.id,
              ...(variant === "named" ? { ids: [staged.id] } : {}),
            }),
          ),
        );
        const bodies = (await Promise.all(responses.map((res) => res.json()))) as Array<{
          attachments?: unknown[];
        }>;
        const linked = await conversationsLinkedTo(staged.file.id);
        expect(linked).toHaveLength(1);
        if (variant === "named")
          expect(responses.map((res) => res.status).sort()).toEqual([200, 404]);
        else expect(bodies.map((body) => body.attachments?.length ?? 0).sort()).toEqual([0, 1]);
        const after = (await (await api("GET", "/v1/chat/composer/attachments")).json()) as {
          items: Staged[];
        };
        expect(after.items).toEqual([]);
      }
    });
  test("a stored file above the inline cap is refused and nothing is staged", async () => {
    const id = await storedFileOfSize("huge.txt", MAX_INLINE_BYTES + 1);
    const res = await api("POST", "/v1/chat/composer/attachments", { $file: id });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { code: string }).code).toBe("too_large");
    const tray = (await (await api("GET", "/v1/chat/composer/attachments")).json()) as {
      items: Staged[];
    };
    expect(tray.items).toEqual([]);
    expect((await api("GET", `/v1/files/${id}`)).status).toBe(200);
  });

  test("a stored file exactly at the inline cap is staged", async () => {
    const id = await storedFileOfSize("edge.txt", MAX_INLINE_BYTES);
    const res = await api("POST", "/v1/chat/composer/attachments", { $file: id });
    expect(res.status).toBe(201);
    const staged = (await res.json()) as Staged;
    expect((await api("DELETE", `/v1/chat/composer/attachments/${staged.id}`)).status).toBe(204);
  });

  test("the tray holds at most ten files", async () => {
    for (let i = 0; i < 10; i++)
      expect(
        (await api("POST", "/v1/chat/composer/attachments", upload(`f${i}.txt`, `file ${i}`)))
          .status,
      ).toBe(201);
    const full = await api("POST", "/v1/chat/composer/attachments", upload("f10.txt", "one more"));
    expect(full.status).toBe(409);
    expect(((await full.json()) as { code: string }).code).toBe("composer_full");
  });

  test("a system account has no composer", async () => {
    expect((await api("GET", "/v1/chat/composer/attachments", undefined, accountKey)).status).toBe(
      403,
    );
  });

  test("an invalid upload is refused", async () => {
    const res = await api("POST", "/v1/chat/composer/attachments", {
      filename: "empty.txt",
      content_base64: "",
    });
    expect(res.status).toBe(400);
  });
});

describe("bug #1773: a refused composer attachment changes nothing", () => {
  const COMPOSER = "/v1/chat/composer/attachments";
  let people = 0;

  async function newPerson(): Promise<string> {
    const [user] = await srv.db
      .insert(users)
      .values({
        tenant_id: srv.tenantId,
        email: `refused-${++people}@composer.test.local`,
        role_id: await builtinRoleId(srv.db, "admin"),
      })
      .returning();
    const key = `wf_live_${nextKeyHex(24)}`;
    await srv.db
      .insert(apiKeys)
      .values({ tenant_id: srv.tenantId, user_id: user!.id, ...keyRow(key) });
    return key;
  }

  async function personWithTray(name: string, count: number) {
    const key = await newPerson();
    for (let i = 0; i < count; i++)
      expect(
        (await api("POST", COMPOSER, upload(`${name}-${i}.txt`, `${name} ${i}`), key)).status,
      ).toBe(201);
    return key;
  }

  async function trayFileIds(key: string) {
    const res = await api("GET", COMPOSER, undefined, key);
    return ((await res.json()) as { items: Staged[] }).items.map((item) => item.file.id);
  }

  async function inventory() {
    const rows = await srv.db
      .select({ id: files.id, slug: files.slug, deleted_at: files.deleted_at })
      .from(files)
      .where(eq(files.tenant_id, srv.tenantId))
      .orderBy(files.id);
    const objects = await getObjectStore().list(`${srv.tenantId}/`);
    return { rows, objects: objects.map((object) => object.key).sort() };
  }

  async function expectFull(res: Response) {
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("composer_full");
  }

  async function duringNextPut<T>(rival: () => Promise<void>, run: () => Promise<T>): Promise<T> {
    const store = getObjectStore();
    const put = store.put.bind(store);
    let started = false;
    const spy = spyOn(store, "put").mockImplementation(async (objectKey, bytes) => {
      if (!started) {
        started = true;
        await rival();
      }
      return put(objectKey, bytes);
    });
    try {
      const result = await run();
      expect(started).toBe(true);
      return result;
    } finally {
      spy.mockRestore();
    }
  }

  test("a refused eleventh upload leaves no file record and no stored bytes", async () => {
    const key = await personWithTray("full", 10);
    const tray = await trayFileIds(key);
    const before = await inventory();
    await expectFull(await api("POST", COMPOSER, upload("eleventh.txt", "eleventh"), key));
    expect(await inventory()).toEqual(before);
    expect(await trayFileIds(key)).toEqual(tray);
  });

  test("a refused upload keeps the file that already had the same content", async () => {
    const key = await personWithTray("existing", 10);
    const stored = await api("POST", "/v1/files/inline", upload("known.txt", "known"), key);
    expect(stored.status).toBe(201);
    const before = await inventory();
    await expectFull(await api("POST", COMPOSER, upload("again.txt", "known"), key));
    const { id } = (await stored.json()) as { id: string };
    await expectFull(await api("POST", COMPOSER, { $file: id }, key));
    expect(await inventory()).toEqual(before);
  });

  test("a refused upload does not bring back a deleted file with the same content", async () => {
    const key = await personWithTray("deleted", 10);
    const stored = await api("POST", "/v1/files/inline", upload("gone.txt", "gone"), key);
    const { id } = (await stored.json()) as { id: string };
    expect((await api("DELETE", `/v1/files/${id}`, undefined, key)).ok).toBe(true);
    const before = await inventory();
    await expectFull(await api("POST", COMPOSER, upload("gone.txt", "gone"), key));
    expect(await inventory()).toEqual(before);
  });

  test("a full composer still refreshes a file it already holds", async () => {
    const key = await personWithTray("refresh", 10);
    const before = await inventory();
    const res = await api("POST", COMPOSER, upload("refresh-3.txt", "refresh 3"), key);
    expect(res.status).toBe(201);
    expect(await inventory()).toEqual(before);
    expect(await trayFileIds(key)).toHaveLength(10);
  });

  test("an invalid upload to a full composer is still named invalid", async () => {
    const key = await personWithTray("invalid", 10);
    const huge = "x".repeat(MAX_INLINE_BYTES + 1);
    expect((await api("POST", COMPOSER, upload("huge.txt", huge), key)).status).toBe(413);
  });

  test("two uploads for the last free place leave one entry and one new file", async () => {
    for (let round = 0; round < 4; round++) {
      const key = await personWithTray(`last-${round}`, 9);
      const before = await inventory();
      const store = getObjectStore();
      const put = store.put.bind(store);
      const decided = Promise.withResolvers<void>();
      let storing = 0;
      const spy = spyOn(store, "put").mockImplementation(async (objectKey, bytes) => {
        if (++storing === 2) decided.resolve();
        await decided.promise;
        return put(objectKey, bytes);
      });
      const responses = await Promise.all(
        ["a", "b"].map((rival) =>
          api("POST", COMPOSER, upload(`${rival}-${round}.txt`, `${rival} ${round}`), key).finally(
            decided.resolve,
          ),
        ),
      ).finally(() => spy.mockRestore());
      expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
      const winner = (await responses.find((res) => res.status === 201)!.json()) as Staged;
      const tray = await trayFileIds(key);
      expect(tray).toHaveLength(10);
      expect(tray).toContain(winner.file.id);
      const after = await inventory();
      const known = new Set(before.rows.map((row) => row.id));
      expect(after.rows.filter((row) => !known.has(row.id)).map((row) => row.id)).toEqual([
        parseFileIdOrThrow(winner.file.id),
      ]);
      expect(after.objects).toHaveLength(before.objects.length + 1);
    }
  });

  test("two stored files that wait for the same last place are not both admitted", async () => {
    const key = await personWithTray("queue", 9);
    const stored: string[] = [];
    for (const name of ["queue-a", "queue-b"]) {
      const res = await api("POST", "/v1/files/inline", upload(`${name}.txt`, name), key);
      stored.push(((await res.json()) as { id: string }).id);
    }
    const [held] = await trayFileIds(key);
    let requests: Promise<Response[]> | undefined;
    await whileEntryIsHeld(held!, async () => {
      requests = Promise.all(stored.map(($file) => api("POST", COMPOSER, { $file }, key)));
      await untilWaiting(2);
    });
    const responses = await requests!;
    expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await trayFileIds(key)).toHaveLength(10);
  });

  async function waitingForLock() {
    const result = await srv.db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    return result.rows[0]?.n ?? 0;
  }

  async function expectStored(fileId: string, key: string) {
    expect((await api("GET", `/v1/files/${fileId}`, undefined, key)).status).toBe(200);
    const [row] = await srv.db
      .select({ storage_uri: files.storage_uri })
      .from(files)
      .where(and(eq(files.tenant_id, srv.tenantId), eq(files.id, parseFileIdOrThrow(fileId))));
    expect(await getObjectStore().head(storageKey(row!.storage_uri))).not.toBeNull();
  }

  test("a race for the last place never takes a colleague's confirmed upload away", async () => {
    const key = await personWithTray("confirmed", 9);
    const colleague = await newPerson();
    let rival: Response | undefined;
    let confirmed = "";
    const res = await duringNextPut(
      async () => {
        rival = await api("POST", COMPOSER, upload("p.txt", "confirmed p"), key);
        const own = await api(
          "POST",
          "/v1/files/inline",
          upload("q.txt", "confirmed q"),
          colleague,
        );
        expect(own.ok).toBe(true);
        confirmed = ((await own.json()) as { id: string }).id;
      },
      () => api("POST", COMPOSER, upload("q.txt", "confirmed q"), key),
    );
    expect([res.status, rival!.status].sort()).toEqual([201, 409]);
    await expectStored(confirmed, colleague);
  });

  test("a colleague with free places is served while the same content races for a last place", async () => {
    const key = await personWithTray("served", 9);
    const colleague = await personWithTray("served-colleague", 1);
    const [held] = await trayFileIds(colleague);
    const release = Promise.withResolvers<void>();
    let rival: Response | undefined;
    let served: Promise<Response> | undefined;
    let blocker: Promise<void> | undefined;
    const res = await duringNextPut(
      async () => {
        rival = await api("POST", COMPOSER, upload("p.txt", "served p"), key);
        const blocking = Promise.withResolvers<void>();
        blocker = srv.db.transaction(async (tx) => {
          await tx
            .select()
            .from(chatComposerAttachments)
            .where(eq(chatComposerAttachments.file_id, parseFileIdOrThrow(held!)))
            .for("update");
          blocking.resolve();
          await release.promise;
        });
        await blocking.promise;
        served = api("POST", COMPOSER, upload("q.txt", "served q"), colleague);
        await untilWaiting(1);
      },
      () => api("POST", COMPOSER, upload("q.txt", "served q"), key),
    ).finally(() => release.resolve());
    await blocker;
    expect([res.status, rival!.status].sort()).toEqual([201, 409]);
    const answer = await served!;
    expect(answer.status).toBe(201);
    await expectStored(((await answer.json()) as Staged).file.id, colleague);
  });

  test("colleagues who upload the contents of both rivals keep their files", async () => {
    for (let round = 0; round < 6; round++) {
      const key = await personWithTray(`both-${round}`, 9);
      const [uploader, stager] = [await newPerson(), await newPerson()];
      const contents = ["p", "q"].map((name) => upload(`${name}.txt`, `both ${name} ${round}`));
      const [rivals, uploaded, staged] = await Promise.all([
        Promise.all(contents.map((body) => api("POST", COMPOSER, body, key))),
        Promise.all(contents.map((body) => api("POST", "/v1/files/inline", body, uploader))),
        Promise.all(contents.map((body) => api("POST", COMPOSER, body, stager))),
      ]);
      expect(rivals.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(staged.map((res) => res.status)).toEqual([201, 201]);
      for (const res of uploaded) {
        expect(res.ok).toBe(true);
        await expectStored(((await res.json()) as { id: string }).id, uploader);
      }
      expect(await trayFileIds(stager)).toHaveLength(2);
    }
  });

  async function whileEntryIsHeld(fileId: string, run: () => Promise<void>) {
    await srv.db.transaction(async (tx) => {
      await tx
        .select()
        .from(chatComposerAttachments)
        .where(eq(chatComposerAttachments.file_id, parseFileIdOrThrow(fileId)))
        .for("update");
      await run();
    });
  }

  async function untilWaiting(count: number) {
    for (let attempt = 0; attempt < 500 && (await waitingForLock()) < count; attempt++)
      await Bun.sleep(10);
    expect(await waitingForLock()).toBe(count);
  }

  test("losing the last place leaves a deleted file with the same content deleted", async () => {
    const key = await personWithTray("revived", 9);
    const [held] = await trayFileIds(key);
    const stored = await api("POST", "/v1/files/inline", upload("old.txt", "old"), key);
    const { id } = (await stored.json()) as { id: string };
    expect((await api("DELETE", `/v1/files/${id}`, undefined, key)).ok).toBe(true);
    const deletedRow = async () =>
      (await inventory()).rows.find((row) => row.id === parseFileIdOrThrow(id));
    const before = await deletedRow();
    expect(before?.deleted_at).not.toBeNull();
    const answers: Promise<Response>[] = [];
    await whileEntryIsHeld(held!, async () => {
      answers.push(api("POST", COMPOSER, upload("new.txt", "revived winner"), key));
      await untilWaiting(1);
      answers.push(api("POST", COMPOSER, upload("old.txt", "old"), key));
      await untilWaiting(2);
    });
    const [winner, loser] = await Promise.all(answers);
    expect(winner!.status).toBe(201);
    await expectFull(loser!);
    expect(await deletedRow()).toEqual(before!);
  });

  test("an upload whose bytes cannot be stored leaves no entry behind", async () => {
    const key = await personWithTray("unstored", 1);
    const tray = await trayFileIds(key);
    const store = getObjectStore();
    const put = spyOn(store, "put").mockRejectedValue(new Error("store unavailable"));
    const remove = spyOn(store, "delete").mockRejectedValue(new Error("store unavailable"));
    const res = await api("POST", COMPOSER, upload("lost.txt", "unstored"), key).finally(() => {
      put.mockRestore();
      remove.mockRestore();
    });
    expect(res.status).toBe(500);
    expect(await trayFileIds(key)).toEqual(tray);
  });

  test("sending the waiting files and adding another one at once both succeed", async () => {
    const key = await personWithTray("sending", 2);
    const [held] = await trayFileIds(key);
    const [conversation] = await srv.db
      .insert(conversations)
      .values({ tenant_id: srv.tenantId, status: "active" })
      .returning();
    const answers: Promise<Response>[] = [];
    await whileEntryIsHeld(held!, async () => {
      answers.push(api("POST", `${COMPOSER}/claim`, { conversation_id: conversation!.id }, key));
      await untilWaiting(1);
      answers.push(api("POST", COMPOSER, upload("next.txt", "sending next"), key));
      await untilWaiting(2);
    });
    expect((await Promise.all(answers)).map((res) => res.status)).toEqual([200, 201]);
    expect(await trayFileIds(key)).toHaveLength(1);
  });
});
