import { SdkError, SdkErrorCode } from "@modelcontextprotocol/client";
import {
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
} from "@modelcontextprotocol/server";

export function invalidParams(message: string): ProtocolError {
  return new ProtocolError(ProtocolErrorCode.InvalidParams, message);
}

export function resourceNotFound(uri: string, message: string): ResourceNotFoundError {
  return new ResourceNotFoundError(uri, message);
}

export function urlElicitationRequired(message: string): ProtocolError {
  return new ProtocolError(ProtocolErrorCode.UrlElicitationRequired, message);
}

export function isRequestTimeout(error: unknown): boolean {
  return error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout;
}

export function isMethodNotSupportedByProtocolVersion(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { code?: unknown }).code === SdkErrorCode.MethodNotSupportedByProtocolVersion
  );
}
