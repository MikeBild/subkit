export interface SessionLimit {
  open(partition: string): Promise<void>;
  closed(partition: string): void;
}

export function createSessionLimit(
  maxSessions: number | undefined,
  close: (partition: string) => Promise<unknown>,
): SessionLimit {
  const open: string[] = [];
  return {
    async open(partition) {
      if (open.includes(partition)) return;
      while (maxSessions !== undefined && open.length >= maxSessions) {
        const oldest = open.shift();
        if (oldest !== undefined) await close(oldest).catch(() => undefined);
      }
      open.push(partition);
    },
    closed(partition) {
      const index = open.indexOf(partition);
      if (index >= 0) open.splice(index, 1);
    },
  };
}
