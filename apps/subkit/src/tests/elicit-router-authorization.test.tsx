import { afterEach, expect, mock, test } from "bun:test";
import { ElicitRouter } from "@chat-ui/index.ts";
import { cleanup, render } from "ink-testing-library";

afterEach(() => cleanup());

test("AC-1: the authorization card names sign-in and keeps the completion question", () => {
  const instance = render(
    <ElicitRouter
      elicitation={{
        id: "authorization-hold",
        tool_name: "ask_user_confirm",
        summary: "Complete authorization",
        input: {
          kind: "authorization",
          question: "Have you completed authorization in your browser?",
        },
      }}
      onResponse={mock()}
    />,
  );
  expect(instance.lastFrame()).toContain("confirm: authorization");
  expect(instance.lastFrame()).toContain("Have you completed authorization in your browser?");
  expect(instance.lastFrame()).not.toContain("external_write");
});
