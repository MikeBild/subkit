import { _withDriverFetchForTests } from "../connectors/drivers/fetch-seam.ts";
import {
  _withEgressLookupForTests,
  _withEgressTenantOriginForTests,
} from "../connectors/egress-guard.ts";

export { _withDriverFetchForTests as withDriverFetchForTests } from "../connectors/drivers/fetch-seam.ts";

export function withSelfHostedDriverFetchForTests<T>(
  fetchImpl: typeof fetch | null,
  run: () => Promise<T>,
) {
  return _withEgressTenantOriginForTests(
    async () => "self_hosted",
    () => {
      if (!fetchImpl) return _withDriverFetchForTests(fetchImpl, run);
      // Application-level transport doubles see the logical HTTP host after DNS pinning.
      const transport: typeof fetch = Object.assign(
        (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
          const url = new URL(input instanceof Request ? input.url : input);
          const host = new Headers(init?.headers).get("host");
          if (host) url.host = host;
          return fetchImpl(url, init);
        },
        { preconnect: () => {} },
      );
      return _withEgressLookupForTests(
        async () => [{ address: "93.184.216.34", family: 4 }],
        () => _withDriverFetchForTests(transport, run),
      );
    },
  );
}
