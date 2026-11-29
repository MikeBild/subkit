import { useMutation, useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { ApiError, bootstrap, logout } from "@/api/client";
import {
  type WelcomeFailure,
  type WelcomeValues,
  welcomeFailure,
  welcomeRequest,
} from "../model/welcome-model";

export function useWelcomePending() {
  return useQuery({
    queryKey: ["identity-onboarding"],
    queryFn: () => apiCall("get", "/v1/identity/onboarding", {}),
    retry: false,
  });
}

export function useWelcomeSession(enabled: boolean) {
  return useQuery({
    queryKey: ["identity-onboarding-session"],
    queryFn: () => bootstrap(),
    retry: false,
    enabled,
  });
}

export function useWelcomeSubmit({
  csrfToken,
  onSuccess,
  onExpired,
  onStale,
  onFailure,
  onModelSelection,
}: {
  csrfToken: string;
  onSuccess(redirectTo: string): void;
  onExpired(): void;
  onStale(): void;
  onFailure(failure: WelcomeFailure): void;
  onModelSelection(selection: { models: readonly string[]; manual: boolean }): void;
}) {
  return useMutation({
    mutationFn: (values: WelcomeValues) =>
      apiCall("post", "/v1/identity/onboarding", {
        headers: { "x-subkit-onboarding-csrf": csrfToken },
        body: welcomeRequest(values),
      }),
    onSuccess: (result) => onSuccess(result.redirect_to),
    onError: (error) => {
      if (error instanceof ApiError && error.code === "model_selection_required") {
        const models = Array.isArray(error.details?.models)
          ? error.details.models.filter((model): model is string => typeof model === "string")
          : [];
        onModelSelection({ models, manual: error.details?.manual_model === true });
        return;
      }
      const failure = welcomeFailure(error instanceof ApiError ? error : { status: 0, code: null });
      if (failure === "expired") return onExpired();
      if (failure === "stale") return onStale();
      onFailure(failure);
    },
  });
}

export function useWelcomeLeave(onSettled: (endSessionUrl?: string) => void) {
  return useMutation({
    mutationFn: logout,
    onSettled: (result) => onSettled(result?.endSessionUrl ?? undefined),
  });
}
