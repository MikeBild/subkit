import { useState } from "react";
import { LAST_SETUP_STEP } from "../../../shared/local/local-workspace-model.ts";
import { useSignIn } from "../../adapter/index.ts";
import type { LocalSetupModel } from "../../domain/index.ts";
import {
  editForm,
  type FormChange,
  INITIAL_FORM,
  type SetupForm,
  skipInput,
} from "./local-setup-model.ts";

export interface LocalSetupActions {
  edit: (change: FormChange) => void;
  pickFolder: () => void;
  next: () => void;
  back: () => void;
  retry: () => void;
  open: () => void;
  copyDiagnostics: () => void;
  openLogs: () => void;
}

export function useLocalSetup(): { s: LocalSetupModel; form: SetupForm; a: LocalSetupActions } {
  const { view, dispatch } = useSignIn();
  const [draft, setForm] = useState<SetupForm>(INITIAL_FORM);
  if (view?.screen.kind !== "local") throw new Error("LocalSetup needs the local step");
  const s = view.screen;
  const form = draft;
  const edit = (change: FormChange) => setForm((current) => editForm(current, change));
  return {
    s,
    form,
    a: {
      edit,
      pickFolder: () => dispatch({ type: "LocalPickDataFolder" }),
      back: () => dispatch({ type: "LocalBack" }),
      retry: () => {
        const input = s.step === LAST_SETUP_STEP && !s.starting ? skipInput(form) : null;
        dispatch(input ? { type: "LocalFinish", input } : { type: "LocalRetry" });
      },
      open: () => dispatch({ type: "LocalOpen" }),
      copyDiagnostics: () => dispatch({ type: "CopyDiagnostics" }),
      openLogs: () => dispatch({ type: "OpenLogs" }),
      next: () => {
        if (s.step === 0) {
          dispatch({ type: "LocalNext" });
          return;
        }
        if (s.step > 1) {
          dispatch({ type: "LocalOpen" });
          return;
        }
        const input = skipInput(form);
        if (!input) {
          return;
        }
        dispatch({ type: "LocalFinish", input });
      },
    },
  };
}
