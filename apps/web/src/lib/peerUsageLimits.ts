import { EnvironmentSupervisor } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { request, subscribe } from "@t3tools/client-runtime/rpc";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { usageMcpSnapshot } from "@t3tools/shared/usageMcpSnapshot";
import type * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

type PeerUsageLimitsError =
  | Effect.Error<
      | ReturnType<typeof request<typeof WS_METHODS.serverGetConfig>>
      | ReturnType<typeof import("../rpc/peerUsageRefresh").refresh>
    >
  | Stream.Error<ReturnType<typeof subscribe<typeof WS_METHODS.subscribeServerConfig>>>
  | Cause.NoSuchElementError
  | Cause.TimeoutError;

export const readPeerUsageLimits = Effect.fn("web.peerUsageLimits.read")(function* (
  refresh: boolean,
): Effect.fn.Return<
  { environmentId: EnvironmentId; snapshot: ReturnType<typeof usageMcpSnapshot> },
  PeerUsageLimitsError,
  EnvironmentSupervisor.EnvironmentSupervisor
> {
  if (refresh) {
    const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
    const rpc = yield* Effect.promise(() => import("../rpc/peerUsageRefresh"));
    yield* rpc.refresh(supervisor.target.environmentId);
  }
  const config = yield* request(WS_METHODS.serverGetConfig, {});
  // Hub snapshots arrive on the config stream, rather than server.getConfig.
  const sources =
    config.usageLimitSources ??
    (config.environment.capabilities.usageLimitSources
      ? yield* subscribe(WS_METHODS.subscribeServerConfig, { usageLimitSources: true }).pipe(
          Stream.filter((event) => event.type === "usageLimitSourcesUpdated"),
          Stream.map((event) => event.payload.sources),
          Stream.runHead,
          Effect.flatMap(Effect.fromOption),
          Effect.timeout("10 seconds"),
        )
      : []);
  return {
    environmentId: config.environment.environmentId,
    snapshot: usageMcpSnapshot(config.providers, sources, DateTime.formatIso(yield* DateTime.now)),
  };
});
