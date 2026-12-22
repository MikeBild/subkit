import type { StreamSocket } from "./takeover.ts";

export function connectStream(url: string): StreamSocket {
  const socket = new WebSocket(url);
  return {
    send(message) {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    },
    close: () => socket.close(),
    onMessage: (listener) => socket.addEventListener("message", (event) => listener(event.data)),
    onClose: (listener) => socket.addEventListener("close", listener),
  };
}
