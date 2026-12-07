import { Actions, Button, Card, type CardChild, type CardElement, CardText } from "chat";

export const APPROVE_ACTION_ID = "approve";
export const DENY_ACTION_ID = "deny";

export interface ApprovalCardOptions {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly description?: string | undefined;
  readonly fields?: Readonly<Record<string, string>> | undefined;
  readonly approveLabel: string;
  readonly denyLabel: string;
}

function body(options: ApprovalCardOptions): CardChild[] {
  const children: CardChild[] = [];
  if (options.description) children.push(CardText(options.description));
  const lines = Object.entries(options.fields ?? {}).map(([key, value]) => `**${key}:** ${value}`);
  if (lines.length > 0) children.push(CardText(lines.join("\n")));
  return children;
}

export function buildApprovalCard(options: ApprovalCardOptions, ref: string): CardElement {
  return Card({
    title: options.title,
    ...(options.subtitle ? { subtitle: options.subtitle } : {}),
    children: [
      ...body(options),
      Actions([
        Button({
          id: APPROVE_ACTION_ID,
          label: options.approveLabel,
          style: "primary",
          value: ref,
        }),
        Button({ id: DENY_ACTION_ID, label: options.denyLabel, style: "danger", value: ref }),
      ]),
    ],
  });
}

export function buildResolvedCard(options: ApprovalCardOptions, outcome: string): CardElement {
  return Card({
    title: options.title,
    ...(options.subtitle ? { subtitle: options.subtitle } : {}),
    children: [...body(options), CardText(outcome)],
  });
}
