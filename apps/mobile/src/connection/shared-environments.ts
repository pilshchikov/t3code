import {
  EnvironmentRegistry,
  EnvironmentSupervisor,
  fetchSharedEnvironmentCatalog,
  PrimaryConnectionTarget,
  isSharedHostConnectionTarget,
  sharedEnvironmentRegistrations,
  type ConnectionCatalogEntry,
  type PreparedConnection,
  type PrimaryConnectionRegistration,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { environmentGatewayPath } from "@t3tools/shared/environmentGateway";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

const DENIED_STATUSES = new Set([401, 403, 404]);

export const discoverSharedHostEnvironments = Effect.fn("mobile.sharedEnvironments.discover")(
  function* (host: PreparedConnection) {
    const authorization = host.httpAuthorization;
    if (
      host.target._tag !== "BearerConnectionTarget" ||
      // A relay token is minted per environment, so it cannot be presented for the host's gateway.
      !(
        authorization?._tag === "Bearer" ||
        (authorization?._tag === "Dpop" && authorization.directConnection !== undefined)
      ) ||
      environmentGatewayPath(host.httpBaseUrl) !== ""
    ) {
      return Option.some<ReadonlyArray<PrimaryConnectionRegistration>>([]);
    }
    const connectionId = host.target.connectionId;
    return yield* fetchSharedEnvironmentCatalog(host, 5_000).pipe(
      Effect.map((catalog) =>
        sharedEnvironmentRegistrations(
          new PrimaryConnectionTarget({
            environmentId: host.environmentId,
            label: host.label,
            httpBaseUrl: host.httpBaseUrl,
            wsBaseUrl: host.socketUrl,
          }),
          catalog,
          { environmentId: host.environmentId, connectionId },
        ),
      ),
      // Revocation and older hosts are authoritative; transport failures retain the last catalog.
      Effect.catchIf(
        (error) =>
          error._tag === "EnvironmentAuthInvalidError" ||
          error._tag === "EnvironmentScopeRequiredError" ||
          (error._tag === "RemoteEnvironmentAuthUndeclaredStatusError" &&
            DENIED_STATUSES.has(error.status)),
        () => Effect.succeed([]),
      ),
      Effect.option,
    );
  },
);

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const discovered = new Map<EnvironmentId, ReadonlyArray<PrimaryConnectionRegistration>>();
    const parents = (entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>) =>
      [...entries.values()].filter(
        (entry) => entry.enabled && entry.target._tag === "BearerConnectionTarget",
      );
    const refresh = Effect.fn("mobile.sharedEnvironments.refresh")(function* () {
      const entries = yield* SubscriptionRef.get(registry.entries);
      const hosts = parents(entries);
      const enabled = new Set(hosts.map((entry) => entry.target.environmentId));
      for (const id of discovered.keys()) if (!enabled.has(id)) discovered.delete(id);
      yield* Effect.forEach(
        hosts,
        (entry) =>
          Effect.gen(function* () {
            const current = yield* registry
              .followStream(
                entry.target.environmentId,
                Stream.fromEffect(
                  Effect.gen(function* () {
                    const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
                    const state = yield* SubscriptionRef.get(supervisor.state);
                    const prepared = yield* SubscriptionRef.get(supervisor.prepared);
                    return state.phase === "connected" ? Option.getOrNull(prepared) : null;
                  }),
                ),
              )
              .pipe(
                Stream.runHead,
                Effect.timeout("2 seconds"),
                Effect.catch(() => Effect.succeedNone),
              );
            const host = Option.getOrNull(current);
            if (!host) return;
            const result = yield* discoverSharedHostEnvironments(host);
            if (Option.isSome(result)) discovered.set(entry.target.environmentId, result.value);
          }),
        { concurrency: 4, discard: true },
      );
      const seen = new Set<EnvironmentId>();
      const registrations = [...discovered.values()].flat().filter((registration) => {
        const id = registration.target.environmentId;
        const existing = entries.get(id);
        if (seen.has(id) || (existing && !isSharedHostConnectionTarget(existing.target)))
          return false;
        seen.add(id);
        return true;
      });
      // Mobile has no desktop-local platform registrations. User-paired routes remain authoritative.
      yield* registry.reconcilePlatform(registrations);
    });
    yield* Stream.merge(
      SubscriptionRef.changes(registry.entries).pipe(
        Stream.map(parents),
        Stream.changesWith(
          (before, after) =>
            before.length === after.length &&
            before.every((entry, index) => entry === after[index]),
        ),
      ),
      Stream.tick("10 seconds").pipe(Stream.drop(1)),
    ).pipe(Stream.runForEach(refresh), Effect.forkScoped);
  }),
);
