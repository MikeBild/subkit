interface StoredSigningSecret {
  secret_placeholder: boolean;
  native_verifier_config: unknown;
}

function skipsSignatureCheck(config: unknown): boolean {
  return typeof config === "object" && config !== null && "skip" in config && config.skip === true;
}

export function signingSecretMissing(hook: StoredSigningSecret): boolean {
  return hook.secret_placeholder && !skipsSignatureCheck(hook.native_verifier_config);
}

export function isEmptySigningSecret(secret: string): boolean {
  return secret.trim().length === 0;
}

function waysToSetSigningSecret(hookId: string): string {
  return (
    "in the Cockpit on the workflow's webhook card (“Set signing secret”), with " +
    `\`subkit hooks set-secret ${hookId} --secret-file <path|->\`, or with ` +
    `\`PUT /v1/webhooks/inbound/${hookId}/secret\``
  );
}

export function signingSecretSetup(hookId: string): string {
  return (
    "The signing secret of this webhook is still missing, so every signed delivery is refused " +
    `with 401. A person with \`inbound_hook:write\` sets it ${waysToSetSigningSecret(hookId)}. ` +
    "Never ask for the secret in a conversation."
  );
}

export function undecryptableSecretHint(hookId: string): string {
  return (
    "the stored signing secret for this binding cannot be decrypted — set it again " +
    `${waysToSetSigningSecret(hookId)} or, if the sender does not sign requests, set the ` +
    'trigger to verify:"none"'
  );
}
