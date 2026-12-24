import {
  SHARED_ENVIRONMENT_PROXY_PREFIX,
  type SharedEnvironmentCatalog,
} from "@t3tools/contracts/environmentSharing";
import * as Effect from "effect/Effect";
import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import { executeAuthenticatedEnvironmentHttpRequest } from "../state/environmentHttpAuth.ts";
import { PrimaryConnectionRegistration } from "./catalog.ts";
import { type PreparedConnection, PrimaryConnectionTarget } from "./model.ts";

export const fetchSharedEnvironmentCatalog = Effect.fn(
  "clientRuntime.connection.fetchSharedEnvironmentCatalog",
)(function* (host: PreparedConnection, timeoutMs: number) {
  return yield* executeAuthenticatedEnvironmentHttpRequest({
    prepared: host,
    signer: yield* Effect.serviceOption(ManagedRelay.ManagedRelayDpopSigner),
    remoteAuthorization: yield* Effect.serviceOption(
      RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization,
    ),
    group: "sharedEnvironments",
    method: "GET",
    url: (urls) => urls.catalog(),
    timeoutMs,
    request: ({ client, headers }) => client.catalog({ headers }),
  });
});

export function sharedEnvironmentRegistrations(
  primary: PrimaryConnectionTarget,
  catalog: SharedEnvironmentCatalog,
  sharedHost?: PrimaryConnectionTarget["sharedHost"],
) {
  return catalog.environments
    .filter((item) => item.environmentId !== primary.environmentId)
    .map((item) => {
      const url = new URL(primary.httpBaseUrl);
      url.pathname = `${SHARED_ENVIRONMENT_PROXY_PREFIX}${encodeURIComponent(item.environmentId)}`;
      url.search = "";
      url.hash = "";
      const ws = new URL(url);
      ws.protocol = ws.protocol === "https:" ? "wss:" : "ws:";
      ws.pathname += "/ws";
      return new PrimaryConnectionRegistration({
        target: new PrimaryConnectionTarget({
          environmentId: item.environmentId,
          label: item.label,
          httpBaseUrl: url.href,
          wsBaseUrl: ws.href,
          ...(sharedHost === undefined ? {} : { sharedHost }),
        }),
      });
    });
}
