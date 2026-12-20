import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";
import type { CredentialBody } from "../model/connector-detail-model";
import { unconfirmedSignInService } from "../model/sign-in-service";

export interface SignInServiceQuestion {
  connectorId: string;
  body: CredentialBody;
  issuer: string;
}

export async function attachCredential(
  connectorId: string,
  body: CredentialBody,
): Promise<SignInServiceQuestion | null> {
  try {
    await apiCall("post", "/v1/connectors/{id}/credentials", { path: { id: connectorId }, body });
    return null;
  } catch (failure) {
    const issuer = unconfirmedSignInService(failure);
    if (issuer === null) throw failure;
    return { connectorId, body, issuer };
  }
}

export function useSignInServiceQuestion(options: {
  onSaved(): void | Promise<void>;
  onError(failure: unknown): void;
}) {
  const [question, setQuestion] = useState<SignInServiceQuestion | null>(null);
  const confirm = useMutation({
    meta: { sensitive: true },
    mutationFn: (asked: SignInServiceQuestion) =>
      attachCredential(asked.connectorId, { ...asked.body, issuer: asked.issuer }),
    onSuccess: async (again) => {
      setQuestion(again);
      if (again === null) await options.onSaved();
    },
    onError: options.onError,
  });
  return {
    question,
    ask: setQuestion,
    confirm: () => question && confirm.mutate(question),
    pending: confirm.isPending,
  };
}
