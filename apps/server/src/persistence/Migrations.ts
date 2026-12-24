import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as DatabaseMigrationProgress from "./DatabaseMigrationProgress.ts";
import {
  DATABASE_MIGRATIONS_FINISHED_MESSAGE,
  DATABASE_MIGRATIONS_STARTED_MESSAGE,
  formatDatabaseMigrationProgress,
} from "@t3tools/shared/databaseMigrationLog";
import {
  reconciledV2PreviewHistory,
  reconcileV2PreviewMigration,
} from "./reconcileV2PreviewMigration.ts";

// Both fork histories used migration 041 for different additive schema changes.
// Run both on fresh databases; 043/044 below repair databases created by either
// history without rewriting the already-recorded migration 041.
const loadMigration0041Combined = () =>
  Promise.all([
    import("./Migrations/041_ProjectionProjectWorkspaceRoots.ts"),
    import("./Migrations/041_AuthSessionClientConnection.ts"),
  ]).then(([workspaceRoots, authSessionConnection]) => ({
    default: workspaceRoots.default.pipe(Effect.andThen(authSessionConnection.default)),
  }));

const migrationEntries = [
  [1, "OrchestrationEvents", () => import("./Migrations/001_OrchestrationEvents.ts")],
  [
    2,
    "OrchestrationCommandReceipts",
    () => import("./Migrations/002_OrchestrationCommandReceipts.ts"),
  ],
  [3, "CheckpointDiffBlobs", () => import("./Migrations/003_CheckpointDiffBlobs.ts")],
  [4, "ProviderSessionRuntime", () => import("./Migrations/004_ProviderSessionRuntime.ts")],
  [5, "Projections", () => import("./Migrations/005_Projections.ts")],
  [
    6,
    "ProjectionThreadSessionRuntimeModeColumns",
    () => import("./Migrations/006_ProjectionThreadSessionRuntimeModeColumns.ts"),
  ],
  [
    7,
    "ProjectionThreadMessageAttachments",
    () => import("./Migrations/007_ProjectionThreadMessageAttachments.ts"),
  ],
  [
    8,
    "ProjectionThreadActivitySequence",
    () => import("./Migrations/008_ProjectionThreadActivitySequence.ts"),
  ],
  [9, "ProviderSessionRuntimeMode", () => import("./Migrations/009_ProviderSessionRuntimeMode.ts")],
  [
    10,
    "ProjectionThreadsRuntimeMode",
    () => import("./Migrations/010_ProjectionThreadsRuntimeMode.ts"),
  ],
  [
    11,
    "OrchestrationThreadCreatedRuntimeMode",
    () => import("./Migrations/011_OrchestrationThreadCreatedRuntimeMode.ts"),
  ],
  [
    12,
    "ProjectionThreadsInteractionMode",
    () => import("./Migrations/012_ProjectionThreadsInteractionMode.ts"),
  ],
  [
    13,
    "ProjectionThreadProposedPlans",
    () => import("./Migrations/013_ProjectionThreadProposedPlans.ts"),
  ],
  [
    14,
    "ProjectionThreadProposedPlanImplementation",
    () => import("./Migrations/014_ProjectionThreadProposedPlanImplementation.ts"),
  ],
  [
    15,
    "ProjectionTurnsSourceProposedPlan",
    () => import("./Migrations/015_ProjectionTurnsSourceProposedPlan.ts"),
  ],
  [
    16,
    "CanonicalizeModelSelections",
    () => import("./Migrations/016_CanonicalizeModelSelections.ts"),
  ],
  [
    17,
    "ProjectionThreadsArchivedAt",
    () => import("./Migrations/017_ProjectionThreadsArchivedAt.ts"),
  ],
  [
    18,
    "ProjectionThreadsArchivedAtIndex",
    () => import("./Migrations/018_ProjectionThreadsArchivedAtIndex.ts"),
  ],
  [
    19,
    "ProjectionSnapshotLookupIndexes",
    () => import("./Migrations/019_ProjectionSnapshotLookupIndexes.ts"),
  ],
  [20, "AuthAccessManagement", () => import("./Migrations/020_AuthAccessManagement.ts")],
  [21, "AuthSessionClientMetadata", () => import("./Migrations/021_AuthSessionClientMetadata.ts")],
  [
    22,
    "AuthSessionLastConnectedAt",
    () => import("./Migrations/022_AuthSessionLastConnectedAt.ts"),
  ],
  [
    23,
    "ProjectionThreadShellSummary",
    () => import("./Migrations/023_ProjectionThreadShellSummary.ts"),
  ],
  [
    24,
    "BackfillProjectionThreadShellSummary",
    () => import("./Migrations/024_BackfillProjectionThreadShellSummary.ts"),
  ],
  [
    25,
    "CleanupInvalidProjectionPendingApprovals",
    () => import("./Migrations/025_CleanupInvalidProjectionPendingApprovals.ts"),
  ],
  [
    26,
    "CanonicalizeModelSelectionOptions",
    () => import("./Migrations/026_CanonicalizeModelSelectionOptions.ts"),
  ],
  [
    27,
    "ProviderSessionRuntimeInstanceId",
    () => import("./Migrations/027_ProviderSessionRuntimeInstanceId.ts"),
  ],
  [
    28,
    "ProjectionThreadSessionInstanceId",
    () => import("./Migrations/028_ProjectionThreadSessionInstanceId.ts"),
  ],
  [
    29,
    "ProjectionThreadDetailOrderingIndexes",
    () => import("./Migrations/029_ProjectionThreadDetailOrderingIndexes.ts"),
  ],
  [
    30,
    "ProjectionThreadShellArchiveIndexes",
    () => import("./Migrations/030_ProjectionThreadShellArchiveIndexes.ts"),
  ],
  [31, "AuthAuthorizationScopes", () => import("./Migrations/031_AuthAuthorizationScopes.ts")],
  [
    32,
    "AuthPairingProofKeyThumbprint",
    () => import("./Migrations/032_AuthPairingProofKeyThumbprint.ts"),
  ],
  [33, "ProjectionThreadsSettled", () => import("./Migrations/033_ProjectionThreadsSettled.ts")],
  [34, "ProjectionThreadsSnoozed", () => import("./Migrations/034_ProjectionThreadsSnoozed.ts")],
  [
    35,
    "ProjectionThreadTitleRegeneration",
    () => import("./Migrations/035_ProjectionThreadTitleRegeneration.ts"),
  ],
  [36, "ProjectionThreadsPinned", () => import("./Migrations/036_ProjectionThreadsPinned.ts")],
  [
    37,
    "ProjectionTurnsKeysetIndex",
    () => import("./Migrations/037_ProjectionTurnsKeysetIndex.ts"),
  ],
  [
    38,
    "ProjectionThreadsPinOrderKey",
    () => import("./Migrations/038_ProjectionThreadsPinOrderKey.ts"),
  ],
  [
    39,
    "ProjectionProjectsDefaultThreadEnvMode",
    () => import("./Migrations/039_ProjectionProjectsDefaultThreadEnvMode.ts"),
  ],
  [
    40,
    "ProjectionProjectFaviconPath",
    () => import("./Migrations/040_ProjectionProjectFaviconPath.ts"),
  ],
  [41, "ProjectionProjectWorkspaceRoots", loadMigration0041Combined],
  [
    42,
    "ProjectionThreadLinkedPullRequest",
    () => import("./Migrations/042_ProjectionThreadLinkedPullRequest.ts"),
  ],
  [
    43,
    "AuthSessionClientConnectionCompat",
    () => import("./Migrations/041_AuthSessionClientConnection.ts"),
  ],
  [
    44,
    "ProjectionProjectWorkspaceRootsCompat",
    () => import("./Migrations/041_ProjectionProjectWorkspaceRoots.ts"),
  ],
  [
    45,
    "ProjectionThreadsUnsettledAt",
    () => import("./Migrations/045_ProjectionThreadsUnsettledAt.ts"),
  ],
  [
    46,
    "ClearAutomaticProjectModelDefaults",
    () => import("./Migrations/044_ClearAutomaticProjectModelDefaults.ts"),
  ],
  [
    47,
    "ProjectionProjectsAutoPull",
    () => import("./Migrations/045_ProjectionProjectsAutoPull.ts"),
  ],
  [
    48,
    "RepairAutomaticSettlementTimestamps",
    () => import("./Migrations/046_RepairAutomaticSettlementTimestamps.ts"),
  ],
  [49, "ProjectionProjectIcon", () => import("./Migrations/047_ProjectionProjectIcon.ts")],
  [
    50,
    "ProjectionThreadBranchPullRequest",
    () => import("./Migrations/048_ProjectionThreadBranchPullRequest.ts"),
  ],
  [
    51,
    "ProjectionThreadsActiveOrderKey",
    () => import("./Migrations/049_ProjectionThreadsActiveOrderKey.ts"),
  ],
  [52, "ProjectMemories", () => import("./Migrations/052_ProjectMemories.ts")],
  [
    53,
    "ProjectionThreadPullRequests",
    () => import("./Migrations/050_ProjectionThreadPullRequests.ts"),
  ],
  [54, "UsageLimitHistory", () => import("./Migrations/054_UsageLimitHistory.ts")],
  [
    55,
    "ProjectionThreadMessageContext",
    () => import("./Migrations/051_ProjectionThreadMessageContext.ts"),
  ],
  [
    56,
    "ProjectionThreadTitleState",
    () => import("./Migrations/052_ProjectionThreadTitleState.ts"),
  ],
  [57, "PullRequestFilesViewed", () => import("./Migrations/053_PullRequestFilesViewed.ts")],
  [
    58,
    "ProjectionThreadsAutoSettleDisabledAt",
    () => import("./Migrations/054_ProjectionThreadsAutoSettleDisabledAt.ts"),
  ],
  [59, "OrchestrationV2", () => import("./Migrations/055_OrchestrationV2.ts")],
  [
    60,
    "OrchestrationV2RedundantIndexes",
    () => import("./Migrations/056_RemoveRedundantProjectionIndexes.ts"),
  ],
  [
    61,
    "ForkWorkspaceCompatibility",
    () => import("./Migrations/061_ForkWorkspaceCompatibility.ts"),
  ],
  [62, "ScheduledTaskWebhooks", () => import("./Migrations/057_ScheduledTaskWebhooks.ts")],
  [63, "WebhookRelayDeliveries", () => import("./Migrations/058_WebhookRelayDeliveries.ts")],
  [64, "McpAppModelContext", () => import("./Migrations/059_McpAppModelContext.ts")],
  [
    65,
    "ThreadSnapshotWindowIndexes",
    () => import("./Migrations/060_ThreadSnapshotWindowIndexes.ts"),
  ],
  [66, "PullRequestReviewGuides", () => import("./Migrations/061_PullRequestReviewGuides.ts")],
  [67, "ThreadFailureLookupIndex", () => import("./Migrations/062_ThreadFailureLookupIndex.ts")],
  [68, "DropUnusedV1Projections", () => import("./Migrations/063_DropUnusedV1Projections.ts")],
  [
    69,
    "CanonicalizeThreadPullRequestLinks",
    () => import("./Migrations/064_CanonicalizeThreadPullRequestLinks.ts"),
  ],
  [70, "CodexUsageNativeTurnIndex", () => import("./Migrations/065_CodexUsageNativeTurnIndex.ts")],
  [
    71,
    "RepairClientSettlementTimestamps",
    () => import("./Migrations/066_RepairClientSettlementTimestamps.ts"),
  ],
  [72, "WebhookDedupe", () => import("./Migrations/067_WebhookDedupe.ts")],
  [73, "ShellStopRequestIndex", () => import("./Migrations/068_ShellStopRequestIndex.ts")],
  [74, "ThreadMessageSearch", () => import("./Migrations/069_ThreadMessageSearch.ts")],
  [75, "PeerLinks", () => import("./Migrations/070_PeerLinks.ts")],
  [76, "PeerLinkFence", () => import("./Migrations/071_PeerLinkFence.ts")],
  [77, "WaitingLinkRequestIndex", () => import("./Migrations/072_WaitingLinkRequestIndex.ts")],
  [78, "ActiveTurnItemIndexes", () => import("./Migrations/073_ActiveTurnItemIndexes.ts")],
  [
    79,
    "ExcludeAttachmentPlaceholdersFromSearch",
    () => import("./Migrations/074_ExcludeAttachmentPlaceholdersFromSearch.ts"),
  ],
  [80, "SubagentDeliveryState", () => import("./Migrations/075_SubagentDeliveryState.ts")],
  [
    81,
    "ProjectionProjectsPinArchive",
    () => import("./Migrations/076_ProjectionProjectsPinArchive.ts"),
  ],
  [
    82,
    "RepairBooleanSettledOverride",
    () => import("./Migrations/077_RepairBooleanSettledOverride.ts"),
  ],
  [
    83,
    "DropOrchestrationEventCorrelationIndex",
    () => import("./Migrations/078_DropOrchestrationEventCorrelationIndex.ts"),
  ],
  [84, "DelegatedRecoveryIndexes", () => import("./Migrations/079_DelegatedRecoveryIndexes.ts")],
  [85, "ScheduledTaskThreadMode", () => import("./Migrations/080_ScheduledTaskThreadMode.ts")],
  [86, "ThreadHistoryRetention", () => import("./Migrations/086_ThreadHistoryRetention.ts")],
  [87, "PromptReferenceLookup", () => import("./Migrations/087_PromptReferenceLookup.ts")],
  [88, "CheckpointRefLookup", () => import("./Migrations/088_CheckpointRefLookup.ts")],
  [89, "ProjectGroupKey", () => import("./Migrations/089_ProjectGroupKey.ts")],
  [
    90,
    "ProjectionMessageSearchText",
    () => import("./Migrations/081_ProjectionMessageSearchText.ts"),
  ],
  [91, "TurnItemConversationIndex", () => import("./Migrations/082_TurnItemConversationIndex.ts")],
  [92, "CommandReadIndexes", () => import("./Migrations/083_CommandReadIndexes.ts")],
  [93, "LastExecutedRunIndex", () => import("./Migrations/084_LastExecutedRunIndex.ts")],
  [94, "TurnItemCounts", () => import("./Migrations/085_TurnItemCounts.ts")],
  [95, "QueuedTurnInputIndex", () => import("./Migrations/086_QueuedTurnInputIndex.ts")],
  [
    96,
    "ProjectionProjectsCustomTitle",
    () => import("./Migrations/087_ProjectionProjectsCustomTitle.ts"),
  ],
  [97, "TurnItemTypeStatusIndex", () => import("./Migrations/088_TurnItemTypeStatusIndex.ts")],
  [98, "ShellThreadReadIndexes", () => import("./Migrations/089_ShellThreadReadIndexes.ts")],
  [99, "AuthConnectDevices", () => import("./Migrations/090_AuthConnectDevices.ts")],
  [100, "AuthConnectDeniedRequests", () => import("./Migrations/091_AuthConnectDeniedRequests.ts")],
  [
    101,
    "QueuedTurnInputIndexJsonValid",
    () => import("./Migrations/092_QueuedTurnInputIndexJsonValid.ts"),
  ],
  [102, "ProviderTurnAttemptIndex", () => import("./Migrations/093_ProviderTurnAttemptIndex.ts")],
  [
    103,
    "TurnItemMessageOrdinalIndex",
    () => import("./Migrations/094_TurnItemMessageOrdinalIndex.ts"),
  ],
  [104, "TurnItemInlineWorkOutput", () => import("./Migrations/095_TurnItemInlineWorkOutput.ts")],
  [
    105,
    "RepairStaleTitleRegeneration",
    () => import("./Migrations/096_RepairStaleTitleRegeneration.ts"),
  ],
  [106, "IssueTrackerBindings", () => import("./Migrations/097_IssueTrackerBindings.ts")],
  [107, "ActiveShellIndexIndexes", () => import("./Migrations/098_ActiveShellIndexIndexes.ts")],
  [108, "BackgroundRecoveryIndexes", () => import("./Migrations/099_BackgroundRecoveryIndexes.ts")],
  [109, "TurnStartReadIndexes", () => import("./Migrations/100_TurnStartReadIndexes.ts")],
  [110, "DelegatedTaskReadIndexes", () => import("./Migrations/101_DelegatedTaskReadIndexes.ts")],
  [111, "ThreadItemCounts", () => import("./Migrations/102_ThreadItemCounts.ts")],
  [
    112,
    "IssueTrackerAdditionalScopes",
    () => import("./Migrations/103_IssueTrackerAdditionalScopes.ts"),
  ],
  [
    113,
    "ProjectionProjectsTrackedFolders",
    () => import("./Migrations/104_ProjectionProjectsTrackedFolders.ts"),
  ],
  [114, "TaskFolders", () => import("./Migrations/105_TaskFolders.ts")],
  [115, "WorktreePathKeyIndex", () => import("./Migrations/106_WorktreePathKeyIndex.ts")],
  [116, "DeferredSlashCommandIndex", () => import("./Migrations/107_DeferredSlashCommandIndex.ts")],
  [117, "AgentFeedback", () => import("./Migrations/108_AgentFeedback.ts")],
  [118, "IssueTrackerAccounts", () => import("./Migrations/109_IssueTrackerAccounts.ts")],
  [119, "Workflows", () => import("./Migrations/110_Workflows.ts")],
  [120, "SupersededRunAttemptIndex", () => import("./Migrations/111_SupersededRunAttemptIndex.ts")],
  [121, "LayoutCommandApprovals", () => import("./Migrations/112_LayoutCommandApprovals.ts")],
  [122, "WorkflowSkippedRuns", () => import("./Migrations/113_WorkflowSkippedRuns.ts")],
  [123, "WorkflowRunIndexes", () => import("./Migrations/114_WorkflowRunIndexes.ts")],
  [124, "WorkflowRunTags", () => import("./Migrations/115_WorkflowRunTags.ts")],
  [125, "ForkHistoryMembership", () => import("./Migrations/116_ForkHistoryMembership.ts")],
  [126, "WorkflowMailSender", () => import("./Migrations/117_WorkflowMailSender.ts")],
  [127, "WorkflowPools", () => import("./Migrations/118_WorkflowPools.ts")],
  [
    128,
    "ForkWorkspaceRootsToTrackedFolders",
    () => import("./Migrations/fork_128_WorkspaceRootsToTrackedFolders.ts"),
  ],
  [129, "WorkflowRunSubject", () => import("./Migrations/119_WorkflowRunSubject.ts")],
  [
    130,
    "PeerLinkReachabilityErrors",
    () => import("./Migrations/120_PeerLinkReachabilityErrors.ts"),
  ],
  [131, "AgentFeedbackErrorCode", () => import("./Migrations/121_AgentFeedbackErrorCode.ts")],
  [132, "WorkflowOpenedRunReceipts", () => import("./Migrations/122_WorkflowOpenedRunReceipts.ts")],
  [133, "WorkflowRunTagIndex", () => import("./Migrations/123_WorkflowRunTagIndex.ts")],
  [134, "PullRequestThreadIndex", () => import("./Migrations/124_PullRequestThreadIndex.ts")],
  [
    135,
    "WorkflowRunReferenceLookup",
    () => import("./Migrations/125_WorkflowRunReferenceLookup.ts"),
  ],
  [
    136,
    "ScheduledTaskPendingOutcome",
    () => import("./Migrations/126_ScheduledTaskPendingOutcome.ts"),
  ],
  [137, "ScheduledRunPromptIndex", () => import("./Migrations/127_ScheduledRunPromptIndex.ts")],
  [
    138,
    "RunRestartContinuationIndex",
    () => import("./Migrations/128_RunRestartContinuationIndex.ts"),
  ],
  [139, "PendingSettleScripts", () => import("./Migrations/129_PendingSettleScripts.ts")],
  [140, "CleanMessageSearchIndex", () => import("./Migrations/130_CleanMessageSearchIndex.ts")],
  [141, "WorkflowRunResultPreviews", () => import("./Migrations/131_WorkflowRunResultPreviews.ts")],
  [
    142,
    "DropCommandReceiptSequenceIndex",
    () => import("./Migrations/132_DropCommandReceiptSequenceIndex.ts"),
  ],
  [
    143,
    "StripStoredToolOutputImageBytes",
    () => import("./Migrations/133_StripStoredToolOutputImageBytes.ts"),
  ],
  [
    144,
    "RefreshLinkLabelSearchText",
    () => import("./Migrations/134_RefreshLinkLabelSearchText.ts"),
  ],
  [145, "ScheduledTaskGateScript", () => import("./Migrations/135_ScheduledTaskGateScript.ts")],
  [
    146,
    "DropUnusedNodeAndTurnItemIndexes",
    () => import("./Migrations/136_DropUnusedNodeAndTurnItemIndexes.ts"),
  ],
  [147, "EffectClaimIndex", () => import("./Migrations/137_EffectClaimIndex.ts")],
  [
    148,
    "ActiveShellIndexDelegatedFrom",
    () => import("./Migrations/138_ActiveShellIndexDelegatedFrom.ts"),
  ],
  [
    149,
    "TurnItemFoldPlanningIndexes",
    () => import("./Migrations/139_TurnItemFoldPlanningIndexes.ts"),
  ],
  [150, "LimitRecoveryWakeIndex", () => import("./Migrations/140_LimitRecoveryWakeIndex.ts")],
  [151, "PendingHandoffIndex", () => import("./Migrations/141_PendingHandoffIndex.ts")],
  [152, "ThreadWorktreeLookupIndex", () => import("./Migrations/142_ThreadWorktreeLookupIndex.ts")],
  [153, "IssueThreadIndex", () => import("./Migrations/143_IssueThreadIndex.ts")],
  [154, "ScheduledTaskSendMode", () => import("./Migrations/144_ScheduledTaskSendMode.ts")],
  [
    155,
    "SubagentResultTransferIndex",
    () => import("./Migrations/145_SubagentResultTransferIndex.ts"),
  ],
  [156, "EffectOutboxPruneIndex", () => import("./Migrations/146_EffectOutboxPruneIndex.ts")],
  [157, "WorkflowStepThreadIndex", () => import("./Migrations/147_WorkflowStepThreadIndex.ts")],
  [158, "HomeWidgets", () => import("./Migrations/148_HomeWidgets.ts")],
  [
    159,
    "HomeWidgetInlineWorkOutput",
    () => import("./Migrations/149_HomeWidgetInlineWorkOutput.ts"),
  ],
  [160, "ActiveThreadGroupIndex", () => import("./Migrations/150_ActiveThreadGroupIndex.ts")],
  [161, "WebhookTaskDueIndex", () => import("./Migrations/151_WebhookTaskDueIndex.ts")],
  [162, "GuestShareLookupIndex", () => import("./Migrations/152_GuestShareLookupIndex.ts")],
  [163, "RunUpdatedEventIndex", () => import("./Migrations/153_RunUpdatedEventIndex.ts")],
  [
    164,
    "WorkflowRunsByWorkflowIndex",
    () => import("./Migrations/154_WorkflowRunsByWorkflowIndex.ts"),
  ],
  [165, "WorkflowExpiryIndexes", () => import("./Migrations/155_WorkflowExpiryIndexes.ts")],
  [166, "WorkflowRunningStepIndex", () => import("./Migrations/156_WorkflowRunningStepIndex.ts")],
  [167, "FreshContextRunIndex", () => import("./Migrations/157_FreshContextRunIndex.ts")],
  [
    168,
    "WorkflowRunsParentWaitIndex",
    () => import("./Migrations/158_WorkflowRunsParentWaitIndex.ts"),
  ],
  [169, "LiveRunForkIndex", () => import("./Migrations/159_LiveRunForkIndex.ts")],
  [
    170,
    "ProjectSettledThreadsIndex",
    () => import("./Migrations/160_ProjectSettledThreadsIndex.ts"),
  ],
  [
    171,
    "TimelineHistoryReadIndexes",
    () => import("./Migrations/161_TimelineHistoryReadIndexes.ts"),
  ],
  [
    172,
    "LegacyCommandReceiptsIndex",
    () => import("./Migrations/162_LegacyCommandReceiptsIndex.ts"),
  ],
  [173, "ThreadMessageCjkSearch", () => import("./Migrations/163_ThreadMessageCjkSearch.ts")],
  [
    174,
    "ProviderThreadNativeIdIndex",
    () => import("./Migrations/164_ProviderThreadNativeIdIndex.ts"),
  ],
  [175, "ProviderTurnUsageIndex", () => import("./Migrations/165_ProviderTurnUsageIndex.ts")],
  [
    176,
    "PendingMergeBackTransferIndex",
    () => import("./Migrations/166_PendingMergeBackTransferIndex.ts"),
  ],
  [177, "RemoteDelegatedTaskIndex", () => import("./Migrations/167_RemoteDelegatedTaskIndex.ts")],
  [178, "TurnPlanningIndexes", () => import("./Migrations/168_TurnPlanningIndexes.ts")],
  [179, "LiveWindowReadIndexes", () => import("./Migrations/169_LiveWindowReadIndexes.ts")],
  [180, "TaskFolderBaseBranch", () => import("./Migrations/170_TaskFolderBaseBranch.ts")],
  [
    181,
    "DeletedThreadWorktreeIndex",
    () => import("./Migrations/171_DeletedThreadWorktreeIndex.ts"),
  ],
  [
    182,
    "PullRequestWatchCandidateIndex",
    () => import("./Migrations/172_PullRequestWatchCandidateIndex.ts"),
  ],
  [183, "RemoteResultIndex", () => import("./Migrations/173_RemoteResultIndex.ts")],
  [184, "DeletedThreadIndex", () => import("./Migrations/174_DeletedThreadIndex.ts")],
  [185, "RunProviderInstanceIndex", () => import("./Migrations/175_RunProviderInstanceIndex.ts")],
  [186, "WorkflowStepThreadIndexes", () => import("./Migrations/176_WorkflowStepThreadIndexes.ts")],
  [
    187,
    "ProviderAutoUpdateReleases",
    () => import("./Migrations/177_ProviderAutoUpdateReleases.ts"),
  ],
  [188, "ScheduledTaskCreatedFrom", () => import("./Migrations/178_ScheduledTaskCreatedFrom.ts")],
  [189, "ContextHandoffWindowIndex", () => import("./Migrations/179_ContextHandoffWindowIndex.ts")],
  [
    190,
    "ScopedMessageSearchThreadTriggers",
    () => import("./Migrations/180_ScopedMessageSearchThreadTriggers.ts"),
  ],
  [191, "RefreshEscapeSearchText", () => import("./Migrations/181_RefreshEscapeSearchText.ts")],
] as const;

export const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

// Startup screens warn before steps that scan or rewrite every turn item, event, or message.
const LONG_MIGRATION_IDS: ReadonlySet<number> = new Set([
  65, 67, 69, 71, 73, 74, 77, 78, 90, 91, 94, 95, 97, 101, 103, 104, 108, 140, 143, 144, 149, 159,
  163, 171, 173, 175, 178, 191,
]);

// The newest migration that can outlast the fixed 30-minute deadline of older service launchers on
// a large database. Under one, a remote update refuses a large database with it pending. Move this
// to a newer migration that rebuilds indexes over every turn item, event, or message.
export const LATEST_DEADLINE_BREAKING_MIGRATION_ID = 149;

// Node accounts for the process's cgroup limit. Leave room for the WAL and other allocations.
export const migrationPrefetchBytes = (availableBytes: number) => Math.floor(availableBytes * 0.75);

// SQLite skips overflow pages during index builds, defeating filesystem read-ahead.
// Closing another descriptor here would drop SQLite's POSIX locks. Only a child opens the file.
const migrationPrefetch = Effect.fn("migrationPrefetch")(
  function* () {
    const platform = yield* HostProcess.Platform;
    if (platform !== "darwin" && platform !== "linux") return;
    const spawner = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
    if (Option.isNone(spawner)) return;
    const sql = yield* SqlClient.SqlClient;
    const [db] = yield* sql<{ file: string; bytes: number }>`
      SELECT file, page_count * page_size AS bytes
      FROM pragma_database_list, pragma_page_count, pragma_page_size
      WHERE name = 'main'
    `;
    const MiB = 1024 * 1024;
    if (!db?.file || db.bytes < 128 * MiB) return;
    const readCommand = (skip: number, count: number) =>
      ChildProcess.make(
        "/bin/dd",
        [`if=${db.file}`, "of=/dev/null", `bs=${MiB}`, `skip=${skip}`, `count=${count}`],
        {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
          ...(platform === "linux" ? { forceKillAfter: "2 seconds" } : {}),
        },
      );

    if (platform === "darwin") {
      const totalMemory = yield* HostProcess.TotalMemoryBytes;
      yield* spawner.value.spawn(readCommand(0, Math.floor(totalMemory() / 2 / MiB)));
      return;
    }

    const available = yield* HostProcess.AvailableMemoryBytes;
    const count = Math.min(
      Math.ceil(db.bytes / (4 * MiB)),
      Math.floor(migrationPrefetchBytes(available()) / (4 * MiB)),
    );
    if (count < 1) return;
    // exitCode scopes each child to its read so a failure stops the other readers before migrations run.
    const read = Effect.fn("Migrations.readRange")(function* (skip: number) {
      const code = yield* spawner.value.exitCode(readCommand(skip, count));
      if (code !== 0) return yield* Effect.fail(code);
    });
    return Effect.forEach([0, count, 2 * count, 3 * count], read, {
      concurrency: "unbounded",
      discard: true,
    }).pipe(Effect.ignore);
  },
  Effect.catch(() => Effect.undefined),
);

const makeMigrationLoader = (throughId?: number): Migrator.Loader<never> =>
  Effect.succeed(
    migrationEntries
      .filter(([id]) => throughId === undefined || id <= throughId)
      .map(([id, name, load]) => [id, name, Effect.promise(load)] as const),
  );

const runMigrationModule = <E, R>(
  load: () => Promise<{ readonly default: Effect.Effect<unknown, E, R> }>,
) => Effect.promise(load).pipe(Effect.flatMap((module) => module.default));

// Released fork databases begin V2 at 59; earlier ids retain their original names.
const FIRST_V2_MIGRATION_ID = 59;
const manifestNames = new Map<number, string>(migrationManifest);
export const BUILD_MIGRATION_HEAD = Math.max(...migrationManifest.map(([id]) => id));
type MigrationRow = { readonly id: number; readonly name: string };

// A track switch is safe only when this build knows the recorded V2 history. Older
// databases can have site-local migrations before V2, so those remain warnings.
export function checkMigrationHistory(
  recorded: ReadonlyArray<MigrationRow>,
  throughId = BUILD_MIGRATION_HEAD,
) {
  const unknown = recorded.findLast(
    ({ id }) => id >= FIRST_V2_MIGRATION_ID && !manifestNames.has(id),
  );
  if (unknown) {
    return {
      reason: `This T3 Code build does not support database migration ${unknown.id}_${unknown.name}. Its latest migration is ${BUILD_MIGRATION_HEAD}. Start the build that wrote the database or update to a release that includes this migration.`,
    };
  }

  // Preview ids move before the migrator skips everything up to the highest recorded id.
  const history =
    throughId < FIRST_V2_MIGRATION_ID ? recorded : reconciledV2PreviewHistory(recorded);
  if (history === null) {
    return {
      reason:
        "Cannot upgrade V2 preview with unexpected later migrations. Start the build that wrote this database.",
    };
  }
  const latest = history.at(-1)?.id ?? 0;
  const names = new Map(history.map(({ id, name }) => [id, name]));
  for (const [id, name] of migrationManifest) {
    if (id < FIRST_V2_MIGRATION_ID || id > latest || id > throughId) continue;
    const actual = names.get(id);
    if (actual !== name) {
      return {
        reason: `This database's migration history would skip ${id}_${name} (recorded: ${actual ?? "nothing"}). Start the build that wrote it, or report this migration history so an upgrade path can be added.`,
      };
    }
  }
  return { history, latest, preview: history !== recorded };
}

export const checkMigrations = Effect.fn("checkMigrations")(function* (throughId?: number) {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return { latest: 0, preview: false };
  const recorded = yield* sql<MigrationRow>`
    SELECT migration_id AS id, name FROM effect_sql_migrations ORDER BY migration_id
  `;
  const result = checkMigrationHistory(recorded, throughId);
  if (result.reason !== undefined) {
    return yield* new Migrator.MigrationError({ kind: "BadState", message: result.reason });
  }
  const divergent = result.history.flatMap(({ id, name }) => {
    const expected = manifestNames.get(id);
    return expected === name ? [] : [`${id}:${name} (this build: ${expected ?? "unknown"})`];
  });
  if (divergent.length > 0) {
    yield* Effect.logWarning(
      "Database migration history diverges from this build; recorded migration ids are skipped, not reconciled by name.",
    ).pipe(Effect.annotateLogs({ divergent }));
  }
  return { latest: result.latest, preview: result.preview };
});

export const isDatabaseBusy = (cause: unknown) =>
  SqlError.isSqlError(cause) && cause.reason._tag === "LockTimeoutError";

// Closing a writer can checkpoint a WAL left by a crashed server, even without a single write.
export const checkDatabaseFile = Effect.fn("checkDatabaseFile")(function* (
  filename: string,
  options?: {
    readonly writerWorker?: boolean;
    readonly sqliteClientLayer?: typeof NodeSqliteClient.layer;
  },
) {
  const clientLayer = options?.sqliteClientLayer ?? NodeSqliteClient.layer;
  yield* checkMigrations().pipe(
    Effect.provide(
      clientLayer({
        ...(options?.writerWorker === undefined ? {} : { writerWorker: options.writerWorker }),
        filename,
        readonly: true,
      }),
    ),
  );
});

const run = Migrator.make({});

export interface RunMigrationsOptions {
  readonly toMigrationInclusive?: number | undefined;
}

export const runMigrations = Effect.fn("runMigrations")(function* ({
  toMigrationInclusive,
}: RunMigrationsOptions = {}) {
  const progress = yield* Effect.serviceOption(DatabaseMigrationProgress.DatabaseMigrationProgress);
  const { latest: checkedLatestId, preview } = yield* checkMigrations(toMigrationInclusive);
  // The desktop waits past its readiness budget until the finished line follows this one.
  if (preview || checkedLatestId < (toMigrationInclusive ?? BUILD_MIGRATION_HEAD)) {
    yield* Effect.log(DATABASE_MIGRATIONS_STARTED_MESSAGE);
  }
  const sql = yield* SqlClient.SqlClient;
  const previewMigrations = !preview
    ? []
    : yield* sql.withTransaction(
        Effect.gen(function* () {
          const reconciled = yield* reconcileV2PreviewMigration();
          if (reconciled.length === 0) return reconciled;
          // Genuine upstream previews used the upstream ledger. Translate only that
          // detected history; released fork ids must never be renumbered.
          const history = yield* sql<{ migration_id: number; name: string }>`
        SELECT migration_id, name FROM effect_sql_migrations WHERE migration_id >= 43
      `;
          yield* sql`UPDATE effect_sql_migrations SET migration_id = migration_id + 1000 WHERE migration_id >= 43`;
          for (const row of history) {
            const entry = migrationEntries.find(
              ([, name]) =>
                name === row.name ||
                (name === "OrchestrationV2RedundantIndexes" &&
                  row.name === "RemoveRedundantProjectionIndexes"),
            );
            if (entry === undefined)
              return yield* new Migrator.MigrationError({
                kind: "BadState",
                message: `Cannot map preview migration ${row.migration_id}:${row.name} into fork history.`,
              });
            yield* sql`UPDATE effect_sql_migrations SET migration_id = ${entry[0]}, name = ${entry[1]}
          WHERE migration_id = ${row.migration_id + 1000}`;
          }
          yield* runMigrationModule(
            () => import("./Migrations/041_AuthSessionClientConnection.ts"),
          );
          yield* runMigrationModule(
            () => import("./Migrations/041_ProjectionProjectWorkspaceRoots.ts"),
          );
          yield* sql`INSERT OR IGNORE INTO effect_sql_migrations (migration_id, name) VALUES
        (43, 'AuthSessionClientConnectionCompat'), (44, 'ProjectionProjectWorkspaceRootsCompat')`;
          // These fork additions predate V2 in the fork, but are absent in upstream previews.
          if (!history.some((row) => row.name === "ProjectMemories")) {
            yield* runMigrationModule(() => import("./Migrations/052_ProjectMemories.ts"));
          }
          if (!history.some((row) => row.name === "UsageLimitHistory")) {
            yield* runMigrationModule(() => import("./Migrations/054_UsageLimitHistory.ts"));
          }
          yield* sql`INSERT OR IGNORE INTO effect_sql_migrations (migration_id, name) VALUES (52, 'ProjectMemories'), (54, 'UsageLimitHistory')`;
          return reconciled.map(([, name]) => {
            const entry = migrationEntries.find(([, expected]) => expected === name)!;
            return [entry[0], entry[1]] as const;
          });
        }),
      );
  // The translated ledger uses fork ids, so recheck it before computing what is pending.
  const latestRecordedId = preview
    ? (yield* checkMigrations(toMigrationInclusive)).latest
    : checkedLatestId;
  const pending = migrationEntries.filter(
    ([id]) =>
      id > latestRecordedId && (toMigrationInclusive === undefined || id <= toMigrationInclusive),
  );
  // One transaction per migration: an index build on a large database can take minutes, and a
  // restart then resumes after the last finished migration instead of rolling all of them back.
  const executedMigrations: Array<readonly [id: number, name: string]> = [...previewMigrations];
  yield* Effect.gen(function* () {
    const prefetch =
      latestRecordedId > 0 && pending.some(([id]) => id === 149 || id === 159 || id === 163)
        ? yield* migrationPrefetch()
        : undefined;
    for (const [index, [id, name]] of pending.entries()) {
      const step = {
        current: index + 1,
        total: pending.length,
        ...(LONG_MIGRATION_IDS.has(id) || (index === 0 && prefetch) ? { long: true } : {}),
      };
      if (Option.isSome(progress)) {
        yield* Ref.set(progress.value.current, step);
      }
      if (latestRecordedId > 0) {
        yield* Effect.log(formatDatabaseMigrationProgress(step)).pipe(
          Effect.annotateLogs({
            migration: `${id}_${name}`,
            progress: `${index + 1} of ${pending.length}`,
          }),
        );
      }
      if (index === 0 && prefetch) yield* prefetch;
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
  }).pipe(
    Effect.scoped,
    Effect.ensuring(Option.isSome(progress) ? Ref.set(progress.value.current, null) : Effect.void),
  );
  const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
  yield* migrations.length === 0
    ? Effect.logDebug("Database schema is current")
    : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

  return executedMigrations;
});
