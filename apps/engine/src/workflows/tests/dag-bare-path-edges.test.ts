import { describe, expect, test } from "bun:test";
import { buildStepDag, detectCycles, topoSort } from "../core/dag.ts";
import type { WorkflowDef } from "../types.ts";

function wf(steps: WorkflowDef["steps"]): WorkflowDef {
  return { name: "t", steps };
}

describe("dag · bare-path edges", () => {
  test("bare-path reference adds a jsonata_bare edge", () => {
    const dag = buildStepDag(
      wf([
        { id: "fetch", kind: "request", method: "GET", url: "https://x/y" },
        {
          id: "shape",
          kind: "request",
          method: "POST",
          url: "https://x/z",
          for_each: "fetch.data.id",
        },
      ]),
    );
    const edge = dag.edges.find((e) => e.from === "shape" && e.to === "fetch");
    expect(edge?.reason).toBe("jsonata_bare");
  });

  test("cycle via bare-path forward refs is detected", () => {
    const dag = buildStepDag(
      wf([
        { id: "a", kind: "transform", expression: "1", data_selector: "b.data" },
        { id: "b", kind: "transform", expression: "$scope.a.data" },
      ]),
    );
    const report = detectCycles(dag);
    expect(report.has_cycle).toBe(true);
    expect(new Set(report.cycles[0]?.nodes ?? [])).toEqual(new Set(["a", "b"]));
  });

  test("bare identifiers in a JavaScript transform add no step edge (#520)", () => {
    const dag = buildStepDag(
      wf([
        { id: "scrape", kind: "request", method: "POST", url: "https://x/scrape" },
        {
          id: "normalise",
          kind: "transform",
          language: "javascript",
          expression:
            "const result = input.scope.scrape.data; if (result.error) return []; return result.selector;",
        },
        {
          id: "send_digest",
          kind: "request",
          method: "POST",
          url: "https://x/send",
          body: "${scope.normalise.data}",
        },
        { id: "result", kind: "transform", expression: "return input.scope.send_digest.status;" },
      ]),
    );
    expect(dag.edges.find((e) => e.from === "normalise" && e.to === "result")).toBeUndefined();
    expect(dag.edges).toContainEqual({ from: "normalise", to: "scrape", reason: "js_scope" });
    expect(detectCycles(dag).has_cycle).toBe(false);
  });

  test("bare-path reference to an UNKNOWN step id does NOT add an edge", () => {
    const dag = buildStepDag(
      wf([
        {
          id: "shape",
          kind: "transform",
          expression: "totally_made_up.data",
        },
      ]),
    );
    expect(dag.edges).toEqual([]);
  });
});

test("data selectors add bounded step references without self or partial-name dependencies", () => {
  const dag = buildStepDag(
    wf([
      { id: "fetch-data", kind: "transform", expression: "1" },
      { id: "fetch", kind: "transform", expression: "2" },
      { id: "unused", kind: "transform", expression: "3" },
      {
        id: "shape",
        kind: "transform",
        expression: "4",
        data_selector: "fetch-data.items + shape",
      },
    ]),
  );
  expect(dag.edges.filter((edge) => edge.reason === "data_selector")).toEqual([
    { from: "shape", to: "fetch-data", reason: "data_selector" },
  ]);
  expect(dag.adjacency.get("shape")).toEqual(["fetch-data"]);
});

test("data selector references at either boundary remain dependencies", () => {
  for (const data_selector of ["fetch", "(fetch)", "fetch.items", "items[fetch]"]) {
    const dag = buildStepDag(
      wf([
        { id: "fetch", kind: "transform", expression: "1" },
        { id: "shape", kind: "transform", expression: "2", data_selector },
      ]),
    );
    expect(dag.edges).toContainEqual({ from: "shape", to: "fetch", reason: "data_selector" });
  }
  for (const data_selector of ["prefixfetch", "fetch_suffix", "fetch-extra", "not_fetch"]) {
    const dag = buildStepDag(
      wf([
        { id: "fetch", kind: "transform", expression: "1" },
        { id: "shape", kind: "transform", expression: "2", data_selector },
      ]),
    );
    expect(dag.edges.filter((edge) => edge.reason === "data_selector")).toEqual([]);
  }
});

describe("bug #1771: plain instruction text is not a step reference", () => {
  const search = (over: Record<string, unknown>) =>
    ({
      id: "search",
      kind: "web_search",
      connection: "openai",
      query: "new listings",
      output_schema: { type: "array" },
      ...over,
    }) as WorkflowDef["steps"][number];

  test("prose that ends a sentence with a step id adds no edge", () => {
    const dag = buildStepDag(
      wf([
        search({
          query: "Refine the search. Then read digest.",
          instructions: "Rate how well it matches the search. The digest. comes later.",
        }),
        {
          id: "digest",
          kind: "model",
          prompt: "Write the digest. Use the search. ${scope.search.data}",
          system: "You write a digest. Never repeat the search.",
          output_schema: { type: "object" },
        },
        {
          id: "send",
          kind: "request",
          method: "POST",
          url: "https://send.example.test/x",
          body: { text: "We send. The digest. follows.", literal: "digest.data.id" },
        },
      ]),
    );
    expect(dag.edges).toEqual([
      { from: "digest", to: "search", reason: "scope_placeholder" },
      { from: "digest", to: "search", reason: "js_scope" },
    ]);
    expect(detectCycles(dag)).toEqual({ has_cycle: false, cycles: [] });
  });

  test("an explicit self reference inside instructions is still a cycle", () => {
    const dag = buildStepDag(wf([search({ instructions: "Compare with ${scope.search.data}" })]));
    expect(detectCycles(dag).cycles).toContainEqual({
      nodes: ["search"],
      reasons: ["scope_placeholder"],
    });
  });

  test("a bare path in every expression field stays a reference, also to the step itself", () => {
    const fields: Array<[string, Record<string, unknown>]> = [
      ["when", { kind: "branch", when: "ID.data.ok", then_steps: [] }],
      ["for_each", { kind: "request", method: "GET", for_each: "ID.data" }],
      ["data_selector", { kind: "request", method: "GET", data_selector: "ID.data" }],
      ["items_from", { kind: "notify_once", items_from: "ID.data", commit_after: "x" }],
      ["input_from", { kind: "transform", language: "html-to-markdown", input_from: "ID.data" }],
      ["expression", { kind: "transform", language: "structured-data", expression: "ID.data" }],
    ];
    for (const [field, step] of fields) {
      for (const target of ["source", "consumer"]) {
        const text = String(step[field]).replace("ID", target);
        const dag = buildStepDag(
          wf([
            { id: "source", kind: "transform", expression: "return 1;" },
            { id: "consumer", ...step, [field]: text } as WorkflowDef["steps"][number],
          ]),
        );
        expect(dag.edges).toContainEqual({ from: "consumer", to: target, reason: "jsonata_bare" });
        expect(detectCycles(dag).has_cycle).toBe(target === "consumer");
      }
    }
  });

  describe("file.source of a parse-file step", () => {
    const parseFile = (file: Record<string, unknown>) =>
      ({
        id: "read",
        kind: "transform",
        language: "parse-file",
        file,
      }) as WorkflowDef["steps"][number];
    const download = (expression: string): WorkflowDef["steps"][number] => ({
      id: "download",
      kind: "transform",
      language: "javascript",
      expression,
    });

    test("is a reference, so the source runs first even when it is declared later", () => {
      const dag = buildStepDag(
        wf([parseFile({ source: "download.data" }), download("return input.input.doc;")]),
      );
      expect(dag.edges).toEqual([{ from: "read", to: "download", reason: "jsonata_bare" }]);
      expect(topoSort(dag)).toEqual(["download", "read"]);
    });

    test("closes a real cycle, also with the step itself", () => {
      const mutual = buildStepDag(
        wf([parseFile({ source: "download.data" }), download("return input.scope.read.data;")]),
      );
      expect(new Set(detectCycles(mutual).cycles[0]?.nodes)).toEqual(new Set(["read", "download"]));
      const self = buildStepDag(wf([parseFile({ source: "read.data" })]));
      expect(detectCycles(self).cycles).toEqual([{ nodes: ["read"], reasons: ["jsonata_bare"] }]);
    });

    test("a run input and the sheet name next to it are no step reference", () => {
      const dag = buildStepDag(
        wf([
          parseFile({ source: "$input.download.doc", sheet: "All of the download. Then read." }),
          download("return 1;"),
        ]),
      );
      expect(dag.edges).toEqual([]);
    });
  });
});
