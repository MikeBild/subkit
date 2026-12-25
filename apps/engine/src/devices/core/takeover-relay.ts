export interface TakeoverTarget {
  readonly command_id: string;
  readonly device_id: string;
}

export type ViewerEvent =
  | { readonly type: "device_key"; readonly public_key: string }
  | { readonly type: "frame"; readonly sealed: Uint8Array }
  | { readonly type: "ended" }
  | { readonly type: "replaced" };

export type DeviceTakeoverEvent =
  | {
      readonly event: "takeover.viewer";
      readonly command_id: string;
      readonly viewer_id: string;
      readonly public_key: string;
    }
  | {
      readonly event: "takeover.input";
      readonly command_id: string;
      readonly viewer_id: string;
      readonly sealed: Uint8Array;
    }
  | { readonly event: "takeover.hand_back"; readonly command_id: string };

interface Viewer {
  readonly viewer_id: string;
  readonly user_id: string;
  readonly public_key: string;
  key: ViewerEvent | null;
  frame: ViewerEvent | null;
  last: ViewerEvent | null;
  wake: (() => void) | null;
}

interface Session {
  readonly target: TakeoverTarget;
  viewer: Viewer;
}

type DeviceListener = (event: DeviceTakeoverEvent) => void;

export interface TakeoverRelay {
  connectDevice(device_id: string, listener: DeviceListener): () => void;
  join(
    target: TakeoverTarget,
    viewer: { viewer_id: string; user_id: string; public_key: string },
  ): boolean;
  accept(target: TakeoverTarget, viewer_id: string, public_key: string): boolean;
  frame(target: TakeoverTarget, viewer_id: string, sealed: Uint8Array): boolean;
  input(command_id: string, viewer_id: string, user_id: string, sealed: Uint8Array): boolean;
  handBack(target: TakeoverTarget): boolean;
  watch(
    command_id: string,
    viewer_id: string,
    user_id: string,
    signal: AbortSignal,
  ): AsyncGenerator<ViewerEvent>;
  watched(command_id: string): boolean;
  end(command_id: string): void;
  size(): number;
}

export function createTakeoverRelay(): TakeoverRelay {
  const sessions = new Map<string, Session>();
  const devices = new Map<string, Set<DeviceListener>>();

  const tell = (device_id: string, event: DeviceTakeoverEvent): boolean => {
    const listeners = devices.get(device_id);
    if (!listeners || listeners.size === 0) return false;
    for (const listener of listeners) listener(event);
    return true;
  };

  const viewerEvent = (session: Session): DeviceTakeoverEvent => ({
    event: "takeover.viewer",
    command_id: session.target.command_id,
    viewer_id: session.viewer.viewer_id,
    public_key: session.viewer.public_key,
  });

  const finish = (viewer: Viewer, event: ViewerEvent) => {
    viewer.last = event;
    viewer.key = null;
    viewer.frame = null;
    viewer.wake?.();
  };

  const viewerOf = (target: TakeoverTarget, viewer_id: string): Viewer | null => {
    const session = sessions.get(target.command_id);
    return session?.target.device_id === target.device_id && session.viewer.viewer_id === viewer_id
      ? session.viewer
      : null;
  };

  return {
    connectDevice(device_id, listener) {
      const listeners = devices.get(device_id) ?? new Set();
      listeners.add(listener);
      devices.set(device_id, listeners);
      for (const session of sessions.values())
        if (session.target.device_id === device_id) listener(viewerEvent(session));
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && devices.get(device_id) === listeners) devices.delete(device_id);
      };
    },
    join(target, input) {
      const previous = sessions.get(target.command_id);
      const session: Session = {
        target,
        viewer: { ...input, key: null, frame: null, last: null, wake: null },
      };
      sessions.set(target.command_id, session);
      if (previous) finish(previous.viewer, { type: "replaced" });
      return tell(target.device_id, viewerEvent(session));
    },
    accept(target, viewer_id, public_key) {
      const viewer = viewerOf(target, viewer_id);
      if (!viewer) return false;
      viewer.key = { type: "device_key", public_key };
      viewer.frame = null;
      viewer.wake?.();
      return true;
    },
    frame(target, viewer_id, sealed) {
      const viewer = viewerOf(target, viewer_id);
      if (!viewer) return false;
      viewer.frame = { type: "frame", sealed };
      viewer.wake?.();
      return true;
    },
    input(command_id, viewer_id, user_id, sealed) {
      const session = sessions.get(command_id);
      if (session?.viewer.viewer_id !== viewer_id || session.viewer.user_id !== user_id)
        return false;
      return tell(session.target.device_id, {
        event: "takeover.input",
        command_id,
        viewer_id,
        sealed,
      });
    },
    handBack(target) {
      return tell(target.device_id, {
        event: "takeover.hand_back",
        command_id: target.command_id,
      });
    },
    async *watch(command_id, viewer_id, user_id, signal) {
      const session = sessions.get(command_id);
      const viewer = session?.viewer;
      if (!session || viewer?.viewer_id !== viewer_id || viewer.user_id !== user_id) return;
      const onAbort = () => viewer.wake?.();
      signal.addEventListener("abort", onAbort);
      try {
        while (!signal.aborted) {
          const event = viewer.key ?? viewer.frame ?? viewer.last;
          if (event === null) {
            await new Promise<void>((resolve) => {
              viewer.wake = resolve;
            });
            viewer.wake = null;
            continue;
          }
          if (event === viewer.key) viewer.key = null;
          else viewer.frame = null;
          yield event;
          if (event === viewer.last) return;
        }
      } finally {
        signal.removeEventListener("abort", onAbort);
        if (sessions.get(command_id) === session) sessions.delete(command_id);
      }
    },
    end(command_id) {
      const session = sessions.get(command_id);
      if (!session) return;
      sessions.delete(command_id);
      finish(session.viewer, { type: "ended" });
    },
    watched: (command_id) => sessions.has(command_id),
    size: () => sessions.size,
  };
}
