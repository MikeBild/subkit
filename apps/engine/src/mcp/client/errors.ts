export type McpPreflightErrorCode =
  | "credential_missing"
  | "credential_invalid"
  | "config_incomplete"
  | "mcp_transport_unsupported"
  | "mcp_stdio_disabled"
  | "mcp_stdio_unavailable_in_container"
  | "mcp_stdio_capacity"
  | "mcp_stdio_start_failed"
  | "mcp_local_command_unconfirmed";

export class McpPreflightError extends Error {
  constructor(
    readonly error_code: McpPreflightErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "McpPreflightError";
  }
}
