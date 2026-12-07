import { useMutation } from "@tanstack/react-query";
import type { useNavigate } from "@tanstack/react-router";
import { apiCall } from "@/api/call";
import { connectorHref } from "@/app/links";
import { connectorSignIn, signInFailure } from "@/features/connectors/api/connector-sign-in";
import { reportFailure } from "@/lib/action-failure";
import type { Translate } from "@/lib/i18n";
import { type ConnectorCard, type TestOutcome, testOutcome } from "../model/connectors-model";

export function useConnectorCardActions({
  navigate,
  t,
  onTested,
}: {
  navigate: ReturnType<typeof useNavigate>;
  t: Translate;
  onTested(id: string, outcome: TestOutcome): void;
}) {
  const test = useMutation({
    mutationFn: (connector: ConnectorCard) =>
      apiCall("post", "/v1/connectors/{id}/test", { path: { id: connector.id } }),
    onSuccess: (result, connector) => onTested(connector.id, testOutcome(result, connector.health)),
    onError: (_error, connector) => onTested(connector.id, "failed"),
  });
  const signIn = useMutation({
    mutationFn: async (connector: ConnectorCard): Promise<{ authorization_url: string } | null> => {
      const route = connectorSignIn(
        await apiCall("get", "/v1/connectors/{id}", { path: { id: connector.id } }),
      );
      if (!route) return null;
      return route.kind === "mcp"
        ? apiCall("post", "/v1/connectors/{id}/mcp/authorize", { path: { id: connector.id } })
        : apiCall("post", "/v1/connectors/{id}/oauth/start", { path: { id: connector.id } });
    },
    onSuccess: (result, connector) => {
      if (result?.authorization_url) window.location.assign(result.authorization_url);
      else void navigate({ to: connectorHref(connector.id) });
    },
    onError: (error, connector) => {
      reportFailure(signInFailure(error, t), error);
      void navigate({ to: connectorHref(connector.id) });
    },
  });
  return { signIn, test };
}
