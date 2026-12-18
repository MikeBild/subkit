import { z } from "zod";

export interface McpAuthConfig {
  kind:
    | "none"
    | "bearer"
    | "basic"
    | "header"
    | "oauth2"
    | "oauth2_client_credentials"
    | "oauth2_private_key_jwt"
    | "enterprise_managed";
  issuer?: string;
  client_id?: string;
  client_id_source?: "operator";
  scope?: string;
  algorithm?: string;
  redirect_uri?: string;
  token_endpoint_auth_method?: "none" | "client_secret_basic" | "client_secret_post";
}

export const McpAuthConfigSchema = z
  .object({
    kind: z.enum([
      "none",
      "bearer",
      "basic",
      "header",
      "oauth2",
      "oauth2_client_credentials",
      "oauth2_private_key_jwt",
      "enterprise_managed",
    ]),
    issuer: z.string().url().optional(),
    client_id: z.string().optional(),
    client_id_source: z.literal("operator").optional(),
    scope: z.string().optional(),
    algorithm: z.string().optional(),
    redirect_uri: z.string().url().optional(),
    token_endpoint_auth_method: z
      .enum(["none", "client_secret_basic", "client_secret_post"])
      .optional(),
  })
  .strict();
