import { useEffect, useRef } from "react";
import { subscribeLiveFrames } from "@/app/live-events";
import { type SigninFinished, signinFinished } from "@/features/connectors";

export function useSignInFinished(listener: (finished: SigninFinished) => void): void {
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(
    () =>
      subscribeLiveFrames((event, data) => {
        const finished = signinFinished(event, data);
        if (finished) latest.current(finished);
      }),
    [],
  );
}
