import ts from "typescript";
import { parseSource } from "./imports.ts";

export const GUESSED_LIVE_STATE_SCOPE =
  /^apps\/cockpit\/src\/features\/(workflows|chat)\/(model|ui)\/.+\.tsx?$/;

export const GUESSED_LIVE_STATE_EXEMPT = /\.(test|stories)\.tsx?$|fixtures?\.tsx?$/;

const APPROVAL_EVIDENCE =
  /\b(live_run_allowed|liveRunAllowed|operating_status|ready_for_new_run|approved)\b/;

const TRIGGER_RECEIVER = /(schedule|hook|trigger|binding)/i;

export interface GuessedLiveStateHit {
  line: number;
  text: string;
}

function isActiveLiteral(node: ts.Expression): boolean {
  return ts.isStringLiteral(node) && node.text === "active";
}

function guessedOperand(node: ts.Expression): boolean {
  if (!ts.isPropertyAccessExpression(node)) return false;
  if (node.name.text === "lifecycle") return true;
  return node.name.text === "state" && TRIGGER_RECEIVER.test(node.expression.getText());
}

function isFunction(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

function backedByApproval(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent)
    if (isFunction(at) && APPROVAL_EVIDENCE.test(at.getText())) return true;
  return false;
}

export function findGuessedLiveState(file: string, text: string): GuessedLiveStateHit[] {
  const source = parseSource(file, text);
  const hits: GuessedLiveStateHit[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(
        node.operatorToken.kind,
      ) &&
      ((guessedOperand(node.left) && isActiveLiteral(node.right)) ||
        (guessedOperand(node.right) && isActiveLiteral(node.left))) &&
      !backedByApproval(node)
    )
      hits.push({
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        text: node.getText(),
      });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}
