export const HTML_PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private,no-store",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
} as const;

export const NEGOTIATED_VARY = "Accept, Cookie";

export function authHtmlResponse(html: string, status = 200): Response {
  return new Response(html, { status, headers: { ...HTML_PAGE_HEADERS } });
}

export function localLoginHtmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      ...HTML_PAGE_HEADERS,
      "content-security-policy": `${HTML_PAGE_HEADERS["content-security-policy"]}; script-src 'self'; connect-src 'self'`,
    },
  });
}

export function negotiatedPageResponse(html: string, status: number): Response {
  return new Response(html, { status, headers: { ...HTML_PAGE_HEADERS, vary: NEGOTIATED_VARY } });
}
