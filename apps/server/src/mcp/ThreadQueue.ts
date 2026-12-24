import { CommandId, type RunId } from "@t3tools/contracts/baseSchemas";
import {
  isProviderNativeSubagentThread,
  type OrchestrationV2Command,
} from "@t3tools/contracts/orchestrationV2";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import type { ThreadQueueInput, ThreadQueueResult } from "@t3tools/contracts/threadQueue";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { queuedRunsInDeliveryOrder } from "../orchestration-v2/QueuedRunOrder.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ThreadMessageIntake from "../orchestration-v2/ThreadMessageIntake.ts";
import { McpInvocationContext, type McpInvocationScope } from "./McpInvocationContext.ts";
import {
  readThread as readQueueThread,
  assertLiveCaller as assertQueueCaller,
  assertTargetWithinLimits,
  dispatchFailure,
} from "./threadAccess.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const MARK = /^\p{M}/u;

// Keep whole grapheme clusters within the code point limit so a flag or joined emoji is never cut.
export function cutQueuedText(text: string, limit: number) {
  const starts: number[] = [];
  let count = 0;
  for (const { index, segment } of graphemes.segment(text)) {
    count += Array.from(segment).length;
    if (count > limit) {
      // Segmenter splits some dependent vowel signs (Myanmar ါ) off their letter; drop the letter too.
      let end = index;
      while (end > 0 && MARK.test(text.slice(end, end + 2))) end = starts.pop() ?? 0;
      return { text: text.slice(0, end), truncated: true };
    }
    starts.push(index);
  }
  return { text, truncated: false };
}

const failure = (code: OrchestratorMcpFailure["code"], message: string) =>
  new OrchestratorMcpFailure({ code, message });
export class ThreadQueue extends Context.Service<
  ThreadQueue,
  {
    readonly manage: (
      scope: McpInvocationScope,
      input: ThreadQueueInput,
    ) => Effect.Effect<ThreadQueueResult, OrchestratorMcpFailure>;
  }
>()("t3/mcp/ThreadQueue") {}
const make = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom;
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  return ThreadQueue.of({
    manage: Effect.fn("ThreadQueue.manage")(function* (scope, input) {
      return yield* Effect.gen(function* () {
        const context = yield* readQueueThread(input.threadId, ["runs"], {
          runStatuses: ["queued", ...ThreadManagementService.ACTIVE_RUN_STATUSES],
        });
        const { projection } = context;
        const required = <A>(value: A | undefined, field: string) =>
          value === undefined
            ? Effect.fail(failure("invalid_request", `This action needs ${field}.`))
            : Effect.succeed(value);
        const queued = projection.runs.filter(
          (run) =>
            run.status === "queued" && (input.action !== "read" || run.id === input.queuedRunId),
        );
        const messages =
          input.action === "list" || input.action === "read"
            ? (yield* threadManagement
                .getProjectThreadRecords(
                  { projectId: projection.thread.projectId, threadId: projection.thread.id },
                  ["messages"],
                  {
                    messageIds: queued.flatMap((run) =>
                      run.userMessageId === null ? [] : [run.userMessageId],
                    ),
                  },
                )
                .pipe(
                  Effect.mapError(() =>
                    failure("orchestration_error", "Unable to read queued messages."),
                  ),
                )).messages
            : [];
        const ordered = queuedRunsInDeliveryOrder({ runs: queued, messages });
        const start = input.cursor ?? 0,
          end = start + (input.limit ?? 20);
        const selected = ordered.slice(start, end);
        const entry = (runId: RunId, limit: number) => {
          const run = projection.runs.find((run) => run.id === runId && run.status === "queued");
          const message = messages.find((message) => message.id === run?.userMessageId);
          if (!run || !message) return undefined;
          return {
            queuedRunId: run.id,
            messageId: message.id,
            ...cutQueuedText(message.text, limit),
          };
        };
        if (input.action === "list") {
          return {
            items: selected.flatMap((run) => {
              const item = entry(run.id, 1000);
              return item ? [item] : [];
            }),
            nextCursor: end < ordered.length ? end : null,
            activeRunId: ThreadManagementService.latestActiveRun(projection)?.id ?? null,
          };
        }
        const runId = yield* required(input.queuedRunId, "queuedRunId");
        if (input.action === "read")
          return (
            entry(runId, 16000) ??
            (yield* failure("invalid_request", "The queued message was not found."))
          );
        if (scope.client?.access === "read-only")
          return yield* failure("capability_denied", "This client has read-only access.");
        yield* assertQueueCaller(context);
        yield* assertTargetWithinLimits(context.limits, projection.thread);
        if (isProviderNativeSubagentThread(projection.thread))
          return yield* failure(
            "thread_not_sendable",
            "Use the provider's native messaging tools for this subagent.",
          );
        const common = {
          threadId: projection.thread.id,
          commandId: CommandId.make(
            [
              "command",
              "mcp-queue",
              scope.requestNamespace,
              input.action,
              input.clientRequestId ?? (yield* random.uuidV4()),
            ]
              .map(encodeURIComponent)
              .join(":"),
          ),
        };
        let command: OrchestrationV2Command;
        switch (input.action) {
          case "edit":
            command = yield* ThreadMessageIntake.withQueuedAttachmentsOnSignOutText({
              ...common,
              type: "queued-run.edit",
              runId,
              text: yield* required(input.text, "text"),
            }).pipe(
              Effect.mapError((error) =>
                error._tag === "EnvironmentAuthorizationError"
                  ? failure(
                      "invalid_request",
                      "A queued message cannot be edited into a provider sign-out.",
                    )
                  : dispatchFailure(error),
              ),
            );
            break;
          case "reorder":
            command = {
              ...common,
              type: "queued-run.reorder",
              runId,
              beforeRunId: yield* required(input.beforeRunId, "beforeRunId"),
            };
            break;
          case "promote_to_steer":
            command = {
              ...common,
              type: "queued-message.promote-to-steer",
              queuedRunId: runId,
              targetRunId: yield* required(input.targetRunId, "targetRunId"),
            };
            break;
          default:
            command = { ...common, type: "queued-run.cancel", runId };
        }
        const result = yield* threadManagement
          .dispatch(command)
          .pipe(Effect.mapError(dispatchFailure));
        return { sequence: result.sequence };
      }).pipe(
        Effect.provideService(McpInvocationContext, scope),
        Effect.provideService(ThreadManagementService.ThreadManagementService, threadManagement),
      );
    }),
  });
});
export const layer = Layer.effect(ThreadQueue, make);
