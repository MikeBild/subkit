import { useState } from "react";
import { useSignIn } from "../../adapter/index.ts";
import type { LocalSetupModel } from "../../domain/index.ts";
import {
  editForm,
  type FormChange,
  finishInput,
  INITIAL_FORM,
  type SetupForm,
  skipInput,
  withDiscoveredModels,
} from "./local-setup-model.ts";

export interface LocalSetupActions {
  edit: (change: FormChange) => void;
  pickFolder: () => void;
  next: () => void;
  back: () => void;
  retry: () => void;
  open: () => void;
  skipAi: () => void;
  copyDiagnostics: () => void;
  openLogs: () => void;
}

export function useLocalSetup(): { s: LocalSetupModel; form: SetupForm; a: LocalSetupActions } {
  const { view, main, dispatch } = useSignIn();
  const [draft, setForm] = useState<SetupForm>(INITIAL_FORM);
  if (view?.screen.kind !== "local") throw new Error("LocalSetup needs the local step");
  const s = view.screen;
  const form = withDiscoveredModels(draft, main?.local.modelServers ?? []);
  const edit = (change: FormChange) => setForm((current) => editForm(current, change));
  return {
    s,
    form,
    a: {
      edit,
      pickFolder: () => dispatch({ type: "LocalPickDataFolder" }),
      back: () => dispatch({ type: "LocalBack" }),
      retry: () => dispatch({ type: "LocalRetry" }),
      open: () => dispatch({ type: "LocalOpen" }),
      copyDiagnostics: () => dispatch({ type: "CopyDiagnostics" }),
      openLogs: () => dispatch({ type: "OpenLogs" }),
      skipAi: () => {
        const input = skipInput(form);
        if (input) dispatch({ type: "LocalFinish", input });
      },
      next: () => {
        if (s.step < 2) {
          dispatch({ type: "LocalNext" });
          return;
        }
        if (s.step > 2) {
          dispatch({ type: "LocalOpen" });
          return;
        }
        const input = finishInput(form);
        if (!input) {
          edit({ field: "aiError", value: true });
          return;
        }
        dispatch({ type: "LocalFinish", input });
        setForm((current) => ({ ...current, key: "" }));
      },
    },
  };
}
