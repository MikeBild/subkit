import type { LiveBridge, LiveWindowState } from "../../shared/live-ipc.ts";

export interface LiveActions {
  stop(): void;
}

export function liveActions(bridge: LiveBridge): LiveActions {
  return {
    stop: () => void bridge.stop(),
  };
}

export function watchLive(bridge: LiveBridge, render: (state: LiveWindowState) => void): void {
  bridge.onState(render);
  void bridge.getState().then((state) => {
    if (state) render(state);
  });
}
