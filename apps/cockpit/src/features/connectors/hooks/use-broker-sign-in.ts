import type { BrokerProviderSlug } from "@shared/broker-providers.ts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiCall } from "@/api/call";
import type { ConnectorCard } from "../model/connectors-model";

export function useBrokerSignIn({
  connector,
  provider,
  open,
  onCompleted,
}: {
  connector: ConnectorCard;
  provider: BrokerProviderSlug;
  open: boolean;
  onCompleted(): void;
}) {
  const client = useQueryClient();
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null);
  const [deliveryId, setDeliveryId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const start = useMutation({
    mutationFn: () =>
      apiCall("post", "/v1/connectors/broker/{provider}/oauth/start", { path: { provider } }),
    onSuccess: (result) => {
      setAuthorizationUrl(result.authorization_url);
      setDeliveryId(result.state);
      setFailed(false);
    },
    onError: () => setFailed(true),
  });
  const { isPending: isStarting, mutate: startBroker } = start;

  useEffect(() => {
    if (!open || authorizationUrl || isStarting || failed) return;
    startBroker();
  }, [authorizationUrl, failed, isStarting, open, startBroker]);

  useEffect(() => {
    if (!open || !deliveryId) return;
    let cancelled = false;
    const expiresAt = Date.now() + 5 * 60_000;
    const advance = async () => {
      try {
        const state = await apiCall(
          "post",
          "/v1/connectors/broker/deliveries/{deliveryId}/status",
          { path: { deliveryId }, body: { provider } },
        );
        if (cancelled) return;
        if (state.status === "pending") {
          if (Date.now() >= expiresAt) setFailed(true);
          else window.setTimeout(() => void advance(), 1500);
          return;
        }
        await apiCall("post", "/v1/connectors/broker/deliveries/{deliveryId}/import", {
          path: { deliveryId },
          body: {
            connector_id: connector.id,
            environment: connector.env === "prod" ? "prod" : "dev",
            provider,
          },
        });
        if (cancelled) return;
        await client.invalidateQueries({ queryKey: ["catalog", "connectors"] });
        setDeliveryId(null);
        setAuthorizationUrl(null);
        onCompleted();
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void advance();
    return () => {
      cancelled = true;
    };
  }, [client, connector.env, connector.id, deliveryId, onCompleted, open, provider]);

  const reset = () => {
    setAuthorizationUrl(null);
    setDeliveryId(null);
    setFailed(false);
  };
  return {
    authorizationUrl,
    isStarting,
    failed,
    reset,
    retry: reset,
  };
}
