export interface SwitcherProject<Thread> {
  readonly projectKey: string;
  readonly threads: readonly Thread[];
}

interface RankedThread {
  readonly key: string;
  readonly projectId: string;
  readonly recentUse: number;
}

export interface SwitcherSelection {
  readonly column: "projects" | "threads";
  readonly project: number;
  readonly thread: number;
}

/** Projects and their threads, latest used first. Projects without threads end the list. */
export function buildSwitcherProjects<
  Thread extends RankedThread,
  Project extends {
    readonly projectKey: string;
    readonly memberProjectRefs: ReadonlyArray<{
      readonly environmentId: string;
      readonly projectId: string;
    }>;
  },
>(projects: readonly Project[], threads: readonly Thread[]) {
  const byProject = new Map<string, Thread[]>();
  for (const thread of threads.toSorted((a, b) => b.recentUse - a.recentUse)) {
    const list = byProject.get(thread.projectId);
    if (list) list.push(thread);
    else byProject.set(thread.projectId, [thread]);
  }
  return projects
    .map((project) => ({
      projectKey: project.projectKey,
      project,
      threads: project.memberProjectRefs
        .flatMap((ref) => byProject.get(`${ref.environmentId}:${ref.projectId}`) ?? [])
        .toSorted((a, b) => b.recentUse - a.recentUse),
    }))
    .toSorted((a, b) => (b.threads[0]?.recentUse ?? -1) - (a.threads[0]?.recentUse ?? -1));
}

/** Starts on the open thread's project, at the latest thread that is not already open. */
export function initialSwitcherSelection(
  projects: ReadonlyArray<SwitcherProject<{ readonly key: string }>>,
  currentThreadKey: string | null,
): SwitcherSelection {
  const project = Math.max(
    0,
    projects.findIndex((entry) => entry.threads.some((thread) => thread.key === currentThreadKey)),
  );
  const threads = projects[project]?.threads ?? [];
  return {
    column: threads.length > 0 ? "threads" : "projects",
    project,
    thread: threads.length > 1 && threads[0]?.key === currentThreadKey ? 1 : 0,
  };
}

const wrap = (index: number, count: number) => (count === 0 ? 0 : (index + count) % count);

export function moveSwitcherSelection(
  projects: ReadonlyArray<SwitcherProject<unknown>>,
  selection: SwitcherSelection,
  move: "up" | "down" | "projects" | "threads",
): SwitcherSelection {
  const threadCount = projects[selection.project]?.threads.length ?? 0;
  if (move === "projects") return { ...selection, column: "projects" };
  if (move === "threads") return threadCount > 0 ? { ...selection, column: "threads" } : selection;
  const delta = move === "up" ? -1 : 1;
  return selection.column === "threads"
    ? { ...selection, thread: wrap(selection.thread + delta, threadCount) }
    : { ...selection, project: wrap(selection.project + delta, projects.length), thread: 0 };
}
