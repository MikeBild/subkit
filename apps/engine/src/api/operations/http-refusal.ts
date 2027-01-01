import type { ToolDenial } from "./index.ts";

const FORBIDDEN = "forbidden";

export const HTTP_REFUSAL = {
  denied_code: FORBIDDEN,
  denyResult: (permission, reason) => ({
    ok: false,
    error_code: FORBIDDEN,
    message: reason,
    data: { error: "permission_denied", permission, reason },
  }),
} as const satisfies ToolDenial;
