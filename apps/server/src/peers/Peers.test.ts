import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import { peerEnvironmentSnapshot } from "@t3tools/shared/peerEnvironmentSnapshot";
// oxlint-disable effecttsgo/node-builtin-import -- modes, symlinks and random bytes need node:fs.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  PEER_FILE_CHUNK_BYTES,
  PEER_FILE_MAX_CHUNK_BYTES,
  type PeerFilesError,
  type PeerRelayReply,
  type PeerRelayRequest,
} from "@t3tools/contracts/peers";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as ServerConfig from "../config.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as PeerFiles from "./PeerFiles.ts";
import * as Peers from "./Peers.ts";

const peer = EnvironmentId.make("environment-peer");

// One PeerFiles stands in for both machines: `here` and `there` are two project folders.
let projectFolders: ReadonlyArray<string> = [];

const layerTest = Peers.layer.pipe(
  Layer.provideMerge(PeerFiles.layer),
  Layer.provide(
    Layer.mock(ProjectService.ProjectService)({
      snapshot: Effect.sync(
        () =>
          ({
            projects:
              projectFolders.length === 0
                ? []
                : [
                    {
                      workspaceRoot: projectFolders[0],
                      trackedFolders: projectFolders
                        .slice(1)
                        .map((path) => ({ path, name: "folder" })),
                      deletedAt: null,
                    },
                  ],
          }) as never,
      ),
    }),
  ),
  Layer.provide(
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      getShellSnapshot: () => Effect.succeed({ threads: [] } as never),
    }),
  ),
  Layer.provideMerge(
    GitVcsDriver.layer.pipe(
      Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-peers-test-" })),
      Layer.provide(VcsProcess.layer),
    ),
  ),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
);

const makeFolders = Effect.acquireRelease(
  Effect.promise(async () => {
    const root = await NodeFSP.realpath(
      await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-peers-")),
    );
    const folders = {
      root,
      here: NodePath.join(root, "here"),
      there: NodePath.join(root, "there"),
      outside: NodePath.join(root, "outside"),
    };
    for (const folder of [folders.here, folders.there, folders.outside]) {
      await NodeFSP.mkdir(folder);
    }
    projectFolders = [folders.here, folders.there];
    return folders;
  }),
  ({ root }) => Effect.promise(() => NodeFSP.rm(root, { recursive: true, force: true })),
);

const snapshotWith = (capabilities: {
  readonly peerFileLargeChunks: boolean;
  readonly peerFileArchives: boolean;
}) =>
  peerEnvironmentSnapshot(
    {
      environment: {
        environmentId: peer,
        label: "Build Mac",
        serverVersion: "0.1.7",
        platform: { os: "darwin", arch: "arm64" },
        capabilities: { repositoryIdentity: true, ...capabilities },
      },
      cwd: "/srv",
      settings: DEFAULT_SERVER_SETTINGS,
      providers: [],
    },
    [],
    { environmentId: peer },
    "2026-10-31T12:00:00.000Z",
  );

/** A relaying client that runs every request against the same PeerFiles. */
const startRelay = (
  options: {
    readonly largeChunks?: boolean;
    readonly archives?: boolean;
    readonly chunks?: number[];
    readonly operations?: string[];
  } = {},
) =>
  Effect.gen(function* () {
    const peers = yield* Peers.Peers;
    const files = yield* PeerFiles.PeerFiles;
    const answer = ({ operation }: PeerRelayRequest): Effect.Effect<PeerRelayReply> => {
      const failed = (error: PeerFilesError) =>
        Effect.succeed<PeerRelayReply>({
          type: "failed",
          code: error.code,
          message: error.message,
        });
      options.operations?.push(operation.type);
      switch (operation.type) {
        case "describe":
          return Effect.succeed({ type: "described", peers: [] });
        case "environment-read":
          if (options.largeChunks === true || options.archives === true)
            return Effect.succeed({
              type: "environment-read",
              result: snapshotWith({
                peerFileLargeChunks: options.largeChunks === true,
                peerFileArchives: options.archives === true,
              }),
            });
          return Effect.succeed({
            type: "failed",
            code: "peer_unreachable",
            message: "This file-only relay does not read environments.",
          });
        case "orchestration-call":
        case "threads-list":
        case "usage-limits":
        case "thread-read":
        case "thread-send":
        case "thread-queue":
        case "thread-wait":
          return Effect.succeed({
            type: "failed",
            code: "peer_unreachable",
            message: "This file-only relay does not handle threads.",
          });
        case "list":
          return files.list(operation.input).pipe(
            Effect.map((result): PeerRelayReply => ({ type: "listed", result })),
            Effect.catch(failed),
          );
        case "read":
          return files.read(operation.input).pipe(
            Effect.map((result): PeerRelayReply => ({ type: "read", result })),
            Effect.catch(failed),
          );
        case "write":
          options.chunks?.push(Buffer.byteLength(operation.input.data, "base64"));
          return files.write(operation.input).pipe(
            Effect.map((result): PeerRelayReply => ({ type: "written", result })),
            Effect.catch(failed),
          );
        case "pack":
          return files.pack(operation.input).pipe(
            Effect.map((result): PeerRelayReply => ({ type: "packed", result })),
            Effect.catch(failed),
          );
        case "unpack":
          return files.unpack(operation.input).pipe(
            Effect.map((result): PeerRelayReply => ({ type: "unpacked", result })),
            Effect.catch(failed),
          );
        case "pack-remove":
          return files
            .removePack(operation.input)
            .pipe(Effect.as<PeerRelayReply>({ type: "pack-removed" }), Effect.catch(failed));
      }
    };
    yield* peers.connect.pipe(
      Stream.runForEach((request) =>
        Effect.flatMap(answer(request), (reply) =>
          peers.respond({ requestId: request.requestId, reply }),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    );
  });

it.layer(layerTest, { excludeTestServices: true })("Peers", (it) => {
  describe("copy", () => {
    it.effect("copies a folder to the other machine and reports what already exists", () =>
      Effect.gen(function* () {
        const peers = yield* Peers.Peers;
        const { here, there } = yield* makeFolders;
        const chunks: number[] = [];
        yield* startRelay({ chunks });
        const large = NodeCrypto.randomBytes(1_300_000);
        yield* Effect.promise(async () => {
          await NodeFSP.writeFile(NodePath.join(here, ".env"), "TOKEN=1\n", { mode: 0o600 });
          await NodeFSP.mkdir(NodePath.join(here, "data"));
          await NodeFSP.writeFile(NodePath.join(here, "data", "large.bin"), large);
          await NodeFSP.mkdir(NodePath.join(here, "node_modules"));
          await NodeFSP.writeFile(NodePath.join(here, "node_modules", "skipped.js"), "");
        });

        const sent = yield* peers.copy({
          environmentId: peer,
          direction: "to_peer",
          localPath: here,
          peerPath: there,
          overwrite: false,
        });

        expect(sent).toEqual({ files: 2, bytes: 8 + large.length, skipped: [] });
        expect(Math.max(...chunks)).toBe(PEER_FILE_CHUNK_BYTES);
        const copied = yield* Effect.promise(async () => ({
          large: await NodeFSP.readFile(NodePath.join(there, "data", "large.bin")),
          envMode: (await NodeFSP.stat(NodePath.join(there, ".env"))).mode & 0o777,
          entries: (await NodeFSP.readdir(there)).sort(),
        }));
        expect(copied.large.equals(large)).toBe(true);
        expect(copied.envMode).toBe(0o600);
        expect(copied.entries).toEqual([".env", "data"]);

        // A remote worker's binary outputs return through the same chunked relay, including
        // files larger than a chunk, without touching an existing local destination.
        const returned = NodePath.join(here, "remote-results");
        const downloaded = yield* peers.copy({
          environmentId: peer,
          direction: "from_peer",
          localPath: returned,
          peerPath: NodePath.join(there, "data"),
          overwrite: false,
        });
        expect(downloaded).toEqual({ files: 1, bytes: large.length, skipped: [] });
        expect(
          yield* Effect.promise(() => NodeFSP.readFile(NodePath.join(returned, "large.bin"))),
        ).toEqual(large);

        const again = yield* peers.copy({
          environmentId: peer,
          direction: "from_peer",
          localPath: here,
          peerPath: there,
          overwrite: false,
        });
        expect(again).toEqual({
          files: 0,
          bytes: 0,
          skipped: [
            { path: ".env", reason: "already exists" },
            { path: "data/large.bin", reason: "already exists" },
          ],
        });
      }),
    );

    it.effect("sends large chunks only to a peer that takes them", () =>
      Effect.gen(function* () {
        const peers = yield* Peers.Peers;
        const { here, there } = yield* makeFolders;
        const chunks: number[] = [];
        yield* startRelay({ largeChunks: true, chunks });
        const large = NodeCrypto.randomBytes(PEER_FILE_MAX_CHUNK_BYTES + 1);
        yield* Effect.promise(() => NodeFSP.writeFile(NodePath.join(here, "game.bin"), large));
        yield* peers.copy({
          environmentId: peer,
          direction: "to_peer",
          localPath: NodePath.join(here, "game.bin"),
          peerPath: NodePath.join(there, "game.bin"),
          overwrite: false,
        });
        expect(chunks).toEqual([PEER_FILE_MAX_CHUNK_BYTES, 1]);
        expect(
          (yield* Effect.promise(() => NodeFSP.readFile(NodePath.join(there, "game.bin")))).equals(
            large,
          ),
        ).toBe(true);
      }),
    );

    it.effect("moves chosen paths as one archive both ways, keeping what already exists", () =>
      Effect.gen(function* () {
        const peers = yield* Peers.Peers;
        const { here, there } = yield* makeFolders;
        const operations: string[] = [];
        yield* startRelay({ archives: true, largeChunks: true, operations });
        const binary = NodeCrypto.randomBytes(300_000);
        yield* Effect.promise(async () => {
          await NodeFSP.mkdir(NodePath.join(here, "target", "release"), { recursive: true });
          await NodeFSP.writeFile(NodePath.join(here, "target", "release", "game"), binary, {
            mode: 0o755,
          });
          await NodeFSP.mkdir(NodePath.join(here, "assets", "node_modules"), { recursive: true });
          await NodeFSP.writeFile(NodePath.join(here, "assets", "a.png"), "a");
          await NodeFSP.writeFile(NodePath.join(here, "assets", "empty"), "");
          await NodeFSP.writeFile(NodePath.join(here, "assets", "node_modules", "x.js"), "");
          await NodeFSP.writeFile(NodePath.join(here, "notes.md"), "left here");
          await NodeFSP.mkdir(NodePath.join(there, "build", "assets"), { recursive: true });
          await NodeFSP.writeFile(NodePath.join(there, "build", "assets", "a.png"), "theirs");
        });
        const sent = yield* peers.copy({
          environmentId: peer,
          direction: "to_peer",
          localPath: here,
          peerPath: NodePath.join(there, "build"),
          overwrite: false,
          include: ["target/release/game", "assets/"],
        });
        expect(sent).toEqual({
          files: 2,
          bytes: binary.length,
          skipped: [{ path: "assets/a.png", reason: "already exists" }],
        });
        expect(operations.filter((type) => type !== "write")).toEqual([
          "environment-read",
          "unpack",
        ]);
        const landed = yield* Effect.promise(async () => ({
          binary: await NodeFSP.readFile(
            NodePath.join(there, "build", "target", "release", "game"),
          ),
          mode:
            (await NodeFSP.stat(NodePath.join(there, "build", "target", "release", "game"))).mode &
            0o777,
          kept: await NodeFSP.readFile(NodePath.join(there, "build", "assets", "a.png"), "utf8"),
          build: (await NodeFSP.readdir(NodePath.join(there, "build"))).sort(),
          here: (await NodeFSP.readdir(here)).sort(),
        }));
        expect(landed.binary.equals(binary)).toBe(true);
        expect(landed.mode).toBe(0o755);
        expect(landed.kept).toBe("theirs");
        expect(landed.build).toEqual(["assets", "target"]);
        expect(landed.here).toEqual(["assets", "notes.md", "target"]);

        const back = NodePath.join(here, "back");
        const received = yield* peers.copy({
          environmentId: peer,
          direction: "from_peer",
          localPath: back,
          peerPath: NodePath.join(there, "build"),
          overwrite: true,
        });
        expect(received).toEqual({ files: 3, bytes: binary.length + 6, skipped: [] });
        expect(yield* Effect.promise(() => NodeFSP.readdir(NodePath.join(there, "build")))).toEqual(
          ["assets", "target"],
        );
        expect(
          yield* Effect.promise(() =>
            NodeFSP.readFile(NodePath.join(back, "assets", "empty"), "utf8"),
          ),
        ).toBe("");
      }),
    );

    it.effect("brings one file here and replaces it only with overwrite", () =>
      Effect.gen(function* () {
        const peers = yield* Peers.Peers;
        const { here, there } = yield* makeFolders;
        yield* startRelay();
        const input = {
          environmentId: peer,
          direction: "from_peer" as const,
          localPath: NodePath.join(here, "config", ".env"),
          peerPath: NodePath.join(there, ".env"),
        };
        yield* Effect.promise(() => NodeFSP.writeFile(input.peerPath, "A=1\n"));
        expect(yield* peers.copy({ ...input, overwrite: false })).toMatchObject({ files: 1 });

        yield* Effect.promise(() => NodeFSP.writeFile(input.peerPath, "A=2\n"));
        const refused = yield* peers.copy({ ...input, overwrite: false }).pipe(Effect.flip);
        expect(refused.code).toBe("already_exists");
        yield* peers.copy({ ...input, overwrite: true });

        expect(yield* Effect.promise(() => NodeFSP.readFile(input.localPath, "utf8"))).toBe(
          "A=2\n",
        );
        expect(
          yield* Effect.promise(() => NodeFSP.readdir(NodePath.dirname(input.localPath))),
        ).toEqual([".env"]);
      }),
    );

    it.effect("says so when no app can relay", () =>
      Effect.gen(function* () {
        const peers = yield* Peers.Peers;
        const failure = yield* peers.describe(null).pipe(Effect.flip);
        expect(failure.code).toBe("no_relay");
      }),
    );
  });

  describe("PeerFiles", () => {
    it.effect("refuses paths outside project folders, symlinks included", () =>
      Effect.gen(function* () {
        const files = yield* PeerFiles.PeerFiles;
        const { here, outside } = yield* makeFolders;
        yield* Effect.promise(async () => {
          await NodeFSP.writeFile(NodePath.join(outside, "secret"), "x");
          await NodeFSP.symlink(outside, NodePath.join(here, "link"));
        });
        const read = (path: string) =>
          files.read({ path, offset: 0, length: 16 }).pipe(Effect.flip);

        expect((yield* read(NodePath.join(outside, "secret"))).code).toBe("outside_projects");
        expect((yield* read(NodePath.join(here, "link", "secret"))).code).toBe("outside_projects");
        expect((yield* read(NodePath.join(here, "..", "outside", "secret"))).code).toBe(
          "outside_projects",
        );
        const written = yield* files
          .write({
            path: NodePath.join(here, "link", "new"),
            transferId: "transfer-1",
            offset: 0,
            data: "",
            last: true,
            overwrite: true,
          })
          .pipe(Effect.flip);
        expect(written.code).toBe("outside_projects");
      }),
    );

    it.effect("lists what Git does not carry", () =>
      Effect.gen(function* () {
        const files = yield* PeerFiles.PeerFiles;
        const git = yield* GitVcsDriver.GitVcsDriver;
        const { here } = yield* makeFolders;
        yield* Effect.promise(async () => {
          await NodeFSP.writeFile(NodePath.join(here, ".gitignore"), ".env\nbuild/\n");
          await NodeFSP.writeFile(NodePath.join(here, "tracked.txt"), "tracked");
          await NodeFSP.writeFile(NodePath.join(here, ".env"), "TOKEN=1");
          await NodeFSP.mkdir(NodePath.join(here, "build"));
          await NodeFSP.writeFile(NodePath.join(here, "build", "out.bin"), "out");
          await NodeFSP.writeFile(NodePath.join(here, "notes.txt"), "untracked");
        });
        yield* git.execute({ operation: "test.init", cwd: here, args: ["init", "--quiet"] });
        yield* git.execute({
          operation: "test.add",
          cwd: here,
          args: ["add", ".gitignore", "tracked.txt"],
        });

        const listed = yield* files.list({
          path: here,
          recursive: false,
          untrackedOnly: true,
          hash: true,
        });

        expect(listed.entries.map((entry) => [entry.path, entry.kind])).toEqual([
          [".env", "file"],
          ["build", "directory"],
          ["notes.txt", "file"],
        ]);
        expect(listed.entries[0]?.sha256).toBe(
          NodeCrypto.createHash("sha256").update("TOKEN=1").digest("hex"),
        );
      }),
    );
  });
});

it.effect.each(["success", "wrong-environment", "denied", "unexpected"] as const)(
  "relays environment configuration and handles %s",
  (scenario) =>
    Effect.gen(function* () {
      const peers = yield* Peers.Peers;
      const snapshot = peerEnvironmentSnapshot(
        {
          environment: {
            environmentId: scenario === "wrong-environment" ? EnvironmentId.make("other") : peer,
            label: "Build Mac",
            serverVersion: "0.1.2",
            platform: { os: "darwin", arch: "arm64" },
            capabilities: { repositoryIdentity: true },
          },
          cwd: "/srv",
          settings: DEFAULT_SERVER_SETTINGS,
          providers: [],
        },
        [],
        { environmentId: peer },
        "2026-10-31T12:00:00.000Z",
      );
      yield* peers.connect.pipe(
        Stream.runForEach(({ requestId, operation }) => {
          expect(operation).toMatchObject({
            type: "environment-read",
            environmentId: peer,
            input: { includeModels: false },
          });
          const reply: PeerRelayReply =
            scenario === "denied"
              ? {
                  type: "failed",
                  code: "capability_denied",
                  message: "Destination read access denied.",
                }
              : scenario === "unexpected"
                ? { type: "described", peers: [] }
                : { type: "environment-read", result: snapshot };
          return peers.respond({ requestId, reply });
        }),
        Effect.forkScoped({ startImmediately: true }),
      );
      const read = peers.readEnvironment({ environmentId: peer, includeModels: false });
      if (scenario === "success") expect(yield* read).toEqual(snapshot);
      else
        expect((yield* read.pipe(Effect.flip)).code).toBe(
          scenario === "denied"
            ? "capability_denied"
            : scenario === "unexpected"
              ? "io_failed"
              : "peer_unreachable",
        );
    }).pipe(Effect.provide(layerTest)),
);
