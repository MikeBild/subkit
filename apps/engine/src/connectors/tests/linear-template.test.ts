import { describe, expect, test } from "bun:test";
import { buildSchema, graphqlSync } from "graphql";
import { loadBuiltinTemplates } from "../templates.ts";

const linearRecipes =
  loadBuiltinTemplates().find((template) => template.slug === "linear")?.recipes ?? [];
const graphqlQueriesOf = (recipeSlug: string) =>
  (linearRecipes.find((recipe) => recipe.slug === recipeSlug)?.workflow.steps ?? [])
    .map((step) => (step as { graphql?: { query?: string } }).graphql?.query ?? "")
    .filter(Boolean);
const teamQueries = linearRecipes
  .flatMap((recipe) => graphqlQueriesOf(recipe.slug))
  .filter((query) => /team\(id:\s*\$\w+/.test(query));
const teamVariableType = (query: string) => {
  const variableName = query.match(/team\(id:\s*\$(\w+)/)?.[1] ?? "";
  return query.match(new RegExp(`\\$${variableName}\\s*:\\s*([\\w!\\[\\]]+)`))?.[1];
};

describe("Linear connector template", () => {
  test.each(["list-issues", "list-cycles"])(
    "%s declares the team(id:) variable as String! (#546)",
    (recipeSlug) => {
      const queries = graphqlQueriesOf(recipeSlug).filter((query) => /team\(id:/.test(query));
      expect(queries).toHaveLength(1);
      expect(teamVariableType(queries[0] ?? "")).toBe("String!");
    },
  );

  test("list-issues requests the selected team's backlog, unstarted and started issues", () => {
    const schema = buildSchema(`
      type Query { team(id: String!): Team! }
      type Team { issues(first: Int, filter: IssueFilter): IssueConnection! }
      input IssueFilter { state: StateFilter }
      input StateFilter { type: StringComparator }
      input StringComparator { eq: String, in: [String!] }
      type IssueConnection { nodes: [Issue!]! }
      type Issue { id: ID!, identifier: String!, title: String!, state: State! }
      type State { name: String! }
    `);
    const states = ["completed", "backlog", "started", "canceled", "unstarted"];
    type IssueArgs = { first: number; filter: { state: { type: { eq?: string; in?: string[] } } } };
    const result = graphqlSync({
      schema,
      source: graphqlQueriesOf("list-issues")[0] ?? "",
      variableValues: { t: "team-ops" },
      rootValue: {
        team: ({ id }: { id: string }) => ({
          issues: ({ first, filter }: IssueArgs) => {
            const type = filter.state.type;
            const nodes = states
              .filter(
                (name) => (!type.eq || name === type.eq) && (!type.in || type.in.includes(name)),
              )
              .slice(0, first)
              .map((name) => ({
                id: id + "-" + name,
                identifier: name,
                title: name,
                state: { name },
              }));
            return { nodes };
          },
        }),
      },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      team: {
        issues: {
          nodes: ["backlog", "started", "unstarted"].map((name) => ({
            id: "team-ops-" + name,
            identifier: name,
            title: name,
            state: { name },
          })),
        },
      },
    });
  });

  test("no Linear recipe passes an ID! variable to team(id:) (#546)", () => {
    expect(teamQueries.length).toBeGreaterThanOrEqual(2);
    expect(teamQueries.map(teamVariableType)).toEqual(teamQueries.map(() => "String!"));
  });
});
