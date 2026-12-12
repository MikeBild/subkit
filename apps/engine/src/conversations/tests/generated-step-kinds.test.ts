import { expect, test } from "bun:test";
import { GeneratedWorkflowSchema } from "../authoring-pipeline.ts";

test("a generated request and its result branch need distinct steps", () => {
  const request = { id: "weather", kind: "request", method: "GET", path: "/weather" };
  const branch = {
    id: "check_weather",
    kind: "branch",
    when: "$scope.weather.status = 200",
    then_steps: ["report"],
    else_steps: ["weather_error"],
  };
  const definition = { name: "Weather report", slug: "weather-report" };
  const arms = ["report", "weather_error"].map((id) => ({
    id,
    kind: "transform",
    language: "javascript",
    expression: "return input;",
  }));
  const valid = GeneratedWorkflowSchema.safeParse({
    ...definition,
    steps: [request, { ...branch, method: null }, ...arms],
  });
  expect(valid.success).toBe(true);
  const mixed = { ...request, ...branch, id: request.id };
  const invalid = GeneratedWorkflowSchema.safeParse({ ...definition, steps: [mixed] });
  expect(invalid.success).toBe(false);
  expect(invalid.error?.issues[0]?.message).toContain("separate request step");
});
