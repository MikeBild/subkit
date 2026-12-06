import type { StreamChunk } from "chat";
import type { TurnEvent } from "../../../conversations/public/authoring.ts";

export class TurnStream implements AsyncIterable<StreamChunk> {
  private readonly queue: StreamChunk[] = [];
  private wake: (() => void) | null = null;
  private closed = false;
  private streamed = "";
  private plan = "";

  get text(): string {
    return this.streamed;
  }

  private emit(chunk: StreamChunk): void {
    if (this.closed) return;
    this.queue.push(chunk);
    this.wake?.();
  }

  push(event: TurnEvent): void {
    switch (event.type) {
      case "text_delta":
        if (!event.text) return;
        this.streamed += event.text;
        this.emit({ type: "markdown_text", text: event.text });
        return;
      case "tool_call_start":
        this.emit({
          type: "task_update",
          id: event.call_id,
          title: event.tool,
          status: "in_progress",
        });
        return;
      case "tool_result":
        this.emit({
          type: "task_update",
          id: event.call_id,
          title: event.tool,
          status: "complete",
        });
        return;
      case "activity":
        if (event.phase === "idle" || event.phase === "tool") return;
        if (!event.label || event.label === this.plan) return;
        this.plan = event.label;
        this.emit({ type: "plan_update", title: event.label });
        return;
      default:
        return;
    }
  }

  close(): void {
    this.closed = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<StreamChunk> {
    for (;;) {
      const next = this.queue.shift();
      if (next) {
        yield next;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
      this.wake = null;
    }
  }
}
