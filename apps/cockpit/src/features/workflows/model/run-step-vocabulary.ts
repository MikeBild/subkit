import type { StepRole } from "@ui/lib/flow-vocabulary";
import { runStepRole, stepConnectorId, stepEffectKind } from "@/features/runs";
import type { Translate, TranslationKey } from "@/lib/i18n";
import type { ServiceIdentity } from "@/lib/service-icons";
import { stepRole } from "./workflow-collection";
import {
  definitionKind,
  type StepKindSource,
  stepDisplayLabel,
  stepKindKey,
  type WorkflowStepDefinition,
} from "./workflow-steps";

export interface RunStepRecord {
  step_key: string;
  kind: string;
  request_meta?: unknown;
  result_preview?: string | null;
}

export interface RunStepVocabularyInput {
  definitions: ReadonlyMap<string, WorkflowStepDefinition>;
  connectorNames: ReadonlyMap<string, string>;
  serviceOf: (connectorId: string) => ServiceIdentity | null;
}

export interface RunStepVocabulary {
  kindOf(step: RunStepRecord): TranslationKey;
  roleOf(step: RunStepRecord): StepRole;
  nameOf(step: RunStepRecord): string;
}

export function runStepVocabulary(input: RunStepVocabularyInput, t: Translate): RunStepVocabulary {
  const connectorOf = (step: RunStepRecord) =>
    stepConnectorId({ result_preview: null, ...step }) ??
    input.definitions.get(step.step_key)?.connectorId ??
    null;
  const kindSource = (step: RunStepRecord): StepKindSource => {
    const id = connectorOf(step);
    const service = id ? input.serviceOf(id) : null;
    const definition = input.definitions.get(step.step_key);
    return definition ? definitionKind(definition, service) : { kind: step.kind, service };
  };
  const kindOf = (step: RunStepRecord) => stepKindKey(kindSource(step));
  return {
    kindOf,
    roleOf: (step) => {
      const definition = input.definitions.get(step.step_key);
      return runStepRole(
        definition ? stepRole(definition) : null,
        stepEffectKind(step),
        kindOf(step) === "workflow.kind.askAi" || step.kind === "model",
      );
    },
    nameOf: (step) => {
      const id = connectorOf(step);
      const definition = input.definitions.get(step.step_key);
      const connector = (id ? input.connectorNames.get(id) : null) ?? definition?.connector;
      return stepDisplayLabel(connector, kindSource(step), t);
    },
  };
}
