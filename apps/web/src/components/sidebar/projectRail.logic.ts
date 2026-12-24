import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";

export interface ProjectRailStatus {
  running: boolean;
  monitoring: boolean;
  completed: boolean;
  input: boolean;
}

export function projectRailStatuses(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  lastVisitedByThread: Readonly<Record<string, string>>,
  now = new Date().toISOString(),
): ReadonlyMap<string, ProjectRailStatus> {
  const projects = new Map<string, ProjectRailStatus>();
  for (const thread of threads) {
    if (thread.archivedAt != null) continue;
    const key = `${thread.environmentId}:${thread.projectId}`;
    const status = projects.get(key) ?? {
      running: false,
      monitoring: false,
      completed: false,
      input: false,
    };
    const threadStatus = resolveThreadListStatus(thread);
    status.running ||= threadStatus === "working";
    status.monitoring ||=
      threadStatus !== "working" && (thread.pendingBackgroundTasks?.length ?? 0) > 0;
    status.input ||=
      threadStatus === "approval" || threadStatus === "input" || threadStatus === "request";
    // Done counts only threads the list shows: subagent results reach their parent, and
    // settled or snoozed threads keep completions the user already set aside.
    status.completed ||=
      isListedThreadLineage(thread.lineage) &&
      thread.settledOverride !== "settled" &&
      !effectiveSnoozed(thread, { now }) &&
      hasUnseenCompletion({
        ...thread,
        lastVisitedAt: resolveThreadLastVisitedAt(
          thread.lastVisitedAt,
          lastVisitedByThread[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
        ),
      });
    projects.set(key, status);
  }
  return projects;
}

export const EMPTY_PROJECT_RAIL_STATUS: ProjectRailStatus = {
  running: false,
  monitoring: false,
  completed: false,
  input: false,
};

export type ProjectRailRingKind = "input" | "completed" | "running" | "monitoring";

export function projectRailRingKinds(status: ProjectRailStatus): ProjectRailRingKind[] {
  const kinds: ProjectRailRingKind[] = [];
  if (status.input) kinds.push("input");
  if (status.completed) kinds.push("completed");
  if (status.running) kinds.push("running");
  else if (status.monitoring) kinds.push("monitoring");
  return kinds;
}

export function combineProjectRailStatuses(
  statuses: Iterable<ProjectRailStatus | undefined>,
): ProjectRailStatus {
  const combined = { ...EMPTY_PROJECT_RAIL_STATUS };
  for (const status of statuses) {
    if (!status) continue;
    combined.running ||= status.running;
    combined.monitoring ||= status.monitoring;
    combined.completed ||= status.completed;
    combined.input ||= status.input;
  }
  return combined;
}

export function projectRailStatusLabel(status: ProjectRailStatus): string {
  return [
    status.running && "Agent working",
    status.monitoring && "Monitoring background work",
    status.completed && "Unread completion",
    status.input && "Input or approval needed",
  ]
    .filter(Boolean)
    .join(", ");
}

export function railGroupStatusSummary(statuses: ReadonlyArray<ProjectRailStatus>): string {
  const working = statuses.filter((status) => status.running).length;
  const input = statuses.filter((status) => status.input).length;
  const unread = statuses.filter((status) => status.completed).length;
  const parts = [`${statuses.length} ${statuses.length === 1 ? "project" : "projects"}`];
  if (working > 0) parts.push(`${working} working`);
  if (input > 0) parts.push(`${input} ${input === 1 ? "needs" : "need"} input`);
  if (unread > 0) parts.push(`${unread} unread`);
  return parts.join(" · ");
}
