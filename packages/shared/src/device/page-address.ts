const PRIVATE_PARAM =
  /(?:^|[_-])(?:code|state|nonce|ticket|key|apikey|sig|signature|auth|authorization|credential|password|passwd|pwd|pass|secret|otp|pin|jwt|sid|email|login|user|username|identifier|phone|tel|mobile|hash|hmac|assertion)(?:$|[_-])|token|session|saml|relaystate/iu;
const LONG_VALUE_CHARS = 64;

export function pageAddress(url: string): string;
export function pageAddress(url: string | null): string | null;
export function pageAddress(url: string | null): string | null {
  if (url === null || !URL.canParse(url)) return url;
  const address = new URL(url);
  if (address.protocol !== "http:" && address.protocol !== "https:") return url;
  address.username = "";
  address.password = "";
  address.hash = "";
  for (const [name, value] of [...address.searchParams])
    if (PRIVATE_PARAM.test(name) || value.length > LONG_VALUE_CHARS)
      address.searchParams.delete(name);
  return address.href;
}
