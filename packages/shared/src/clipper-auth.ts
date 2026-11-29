export const CLIPPER_SCOPE = "subkit:clip";
export const CLIPPER_RESOURCE_PATH = "/v1/intake";
export const CLIPPER_PERMISSIONS = ["intake:read", "intake:write"] as const;

export function clipperRequest(method: string, path: string): boolean {
  return (
    (method === "GET" && (path === "/v1/categories" || path === "/v1/intake/default-category")) ||
    (method === "POST" && path === "/v1/intake/items")
  );
}
