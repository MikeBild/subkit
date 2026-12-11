import { getConfig } from "../../config/index.ts";
import {
  cannedConnectorWorkflowPlan,
  cannedListPrivateGithubReposPlan,
  cannedListUsersPlan,
  cannedOpenMeteoBerlinPlan,
  detectConfiguredProvider,
  getMockProvider,
} from "../../llm/index.ts";

const OPEN_METEO =
  /open.?meteo|berlin.*(weather|wetter)|(weather|wetter).*berlin|tomorrow.*forecast/i;
const ENGINE_ONBOARDING =
  /subkit engine onboarding|guided connector workflow|connect the subkit engine/i;
const LIST_USERS = /list.*users/i;
const GITHUB_REPOS = /workflow.*(github|git\s*hub).*(private|priv)?.*repos?/i;

export async function applyCannedMockPlan(p: {
  tenant_id: string;
  conversation_id: string;
  message: string;
  connector_id: string | null;
}): Promise<void> {
  if (detectConfiguredProvider({ tenantId: p.tenant_id }) !== "mock") return;
  const mock = getMockProvider();
  if (mock.conversePlans.has(p.conversation_id)) return;
  const connector = p.connector_id ?? undefined;
  if (OPEN_METEO.test(p.message))
    mock.setConversePlan(p.conversation_id, cannedOpenMeteoBerlinPlan());
  else if (ENGINE_ONBOARDING.test(p.message)) {
    const baseUrl = getConfig().server.public_base_url || "http://127.0.0.1:8080";
    mock.setConversePlan(p.conversation_id, cannedConnectorWorkflowPlan(baseUrl));
  } else if (LIST_USERS.test(p.message))
    mock.setConversePlan(p.conversation_id, cannedListUsersPlan(connector));
  else if (GITHUB_REPOS.test(p.message))
    mock.setConversePlan(p.conversation_id, cannedListPrivateGithubReposPlan(connector));
}
