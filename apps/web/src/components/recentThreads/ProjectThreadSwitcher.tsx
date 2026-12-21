import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { use, useEffect, useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { useSidebarProjectScope } from "../../hooks/useSidebarProjectScope";
import { useStableCallback } from "../../hooks/useStableCallback";
import { registerCommands } from "../../shortcuts/dispatcher";
import {
  buildThreadRouteParams,
  isThreadRoutePathname,
  resolveThreadRouteRef,
} from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { ProjectFavicon } from "../ProjectFavicon";
import { sidebarProviderEntriesAtom } from "../Sidebar";
import { resolveThreadLastVisitedAt, threadShortcutContext } from "../Sidebar.logic";
import { railGroupIdFromScopeKey } from "../sidebar/projectRailGroups.logic";
import { useProjectRailGroupsStore } from "../sidebar/projectRailGroupsStore";
import {
  RelativeTimeLabel,
  resolveSidebarThreadStatus,
  SidebarProviderStack,
  ThreadTopStatusLabel,
  type SidebarProviderEntry,
} from "../sidebar/SidebarThreadRow";
import { CommandDialog, CommandDialogPopup, CommandFooter } from "../ui/command";
import { Kbd, KbdGroup } from "../ui/kbd";
import {
  buildSwitcherProjects,
  initialSwitcherSelection,
  moveSwitcherSelection,
} from "./projectThreadSwitcher.logic";
import {
  OPEN_MODAL_SELECTOR,
  readListedThreads,
  readOpenableThreadKeys,
  recentUseOf,
  threadKeyOf,
} from "./recentThreadSources";
import {
  isRecentThreadSwitcherOpen,
  readThreadHistory,
  setThreadHistory,
} from "./recentThreadVisitsStore";
import { stepThreadHistory } from "./threadHistory.logic";

const EMPTY_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();

type SidebarProjectGroup = ReturnType<typeof useSidebarProjectGroups>[number];

const projectOfThread = (thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">) =>
  `${thread.environmentId}:${thread.projectId}`;

/** Keyboard travel between threads: the visit history, and the list of projects and threads. */
export function ProjectThreadSwitcher() {
  const router = useRouter();
  const registry = use(RegistryContext);
  const [open, setOpen] = useState(false);
  const projectGroups = useSidebarProjectGroups();
  const [projectScopeKey, setProjectScopeKey] = useSidebarProjectScope();

  const openThread = (key: string) => {
    const ref = parseScopedThreadKey(key);
    if (ref === null) return;
    void router.navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };

  // A sidebar showing every project, or a group holding this one, already lists the thread.
  const followProject = (key: string) => {
    if (projectScopeKey === null) return;
    const thread = readListedThreads(registry).find((entry) => threadKeyOf(entry) === key);
    if (thread === undefined) return;
    const projectKey = projectGroups.find((group) =>
      group.memberProjectRefs.some(
        (ref) => `${ref.environmentId}:${ref.projectId}` === projectOfThread(thread),
      ),
    )?.projectKey;
    if (projectKey === undefined) return;
    const railGroupId = railGroupIdFromScopeKey(projectScopeKey);
    const railGroup = useProjectRailGroupsStore
      .getState()
      .groups.find((group) => group.id === railGroupId);
    if (!railGroup?.members.includes(projectKey)) setProjectScopeKey(projectKey);
  };

  const step = useStableCallback((direction: "back" | "forward") => {
    const history = readThreadHistory();
    const currentKey = history.entries[history.index];
    const currentRef = currentKey === undefined ? null : parseScopedThreadKey(currentKey);
    const next = stepThreadHistory(history, {
      direction,
      openable: readOpenableThreadKeys(registry),
      onCurrent:
        history.pending.length > 0 ||
        (currentRef !== null && isThreadRoutePathname(router.latestLocation.pathname, currentRef)),
      older: () =>
        readListedThreads(registry)
          .map((thread) => ({ key: threadKeyOf(thread), recentUse: recentUseOf(thread) }))
          .toSorted((a, b) => b.recentUse - a.recentUse)
          .map(({ key }) => key),
    });
    const target = next?.entries[next.index];
    if (next === null || target === undefined) return;
    setThreadHistory(next);
    followProject(target);
    openThread(target);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Registers the window shortcuts, which act on whichever page is open.
  useEffect(() => {
    const canAct = () =>
      !isCommandPaletteOpen() &&
      !isRecentThreadSwitcherOpen() &&
      document.querySelector(OPEN_MODAL_SELECTOR) === null;
    const travel = (direction: "back" | "forward") => (event: KeyboardEvent) => {
      if (open || !canAct()) return false;
      event.preventDefault();
      event.stopPropagation();
      step(direction);
    };
    return registerCommands(
      {
        "thread.history.back": travel("back"),
        "thread.history.forward": travel("forward"),
        "threadSwitcher.toggle": (event) => {
          if (!open && !canAct()) return false;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) setOpen(!open);
        },
      },
      {
        // Ahead of the editors, which give these keys their own meaning.
        capture: true,
        context: () =>
          threadShortcutContext(resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {})),
      },
    );
  }, [open, router, step]);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      {open ? (
        <SwitcherPopup
          projectGroups={projectGroups}
          onOpen={(projectKey, threadKey) => {
            setOpen(false);
            setProjectScopeKey(projectKey);
            if (threadKey !== null) openThread(threadKey);
          }}
        />
      ) : null}
    </CommandDialog>
  );
}

const scrollIntoView = (node: HTMLElement | null) => node?.scrollIntoView({ block: "nearest" });
const focusNode = (node: HTMLElement | null) => node?.focus({ preventScroll: true });

const ROW_CLASS =
  "flex h-8 cursor-default select-none items-center gap-2.5 rounded-md px-2 text-sm";
const rowTone = (selected: boolean, active: boolean) =>
  selected &&
  (active
    ? "bg-primary/25 text-foreground forced-colors:bg-[Highlight]"
    : "bg-accent text-accent-foreground");

function SwitcherPopup(props: {
  readonly projectGroups: readonly SidebarProjectGroup[];
  readonly onOpen: (projectKey: string, threadKey: string | null) => void;
}) {
  const router = useRouter();
  const registry = use(RegistryContext);
  const gt = useGT();
  const listId = useId();
  const providerEntriesByEnvironment = useAtomValue(sidebarProviderEntriesAtom);
  // Read once, so a working thread cannot move rows under the selection.
  const [{ projects, currentKey, now }] = useState(() => {
    const ref = resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {});
    const openable = readOpenableThreadKeys(registry);
    return {
      currentKey: ref === null ? null : scopedThreadKey(ref),
      now: new Date().toISOString(),
      projects: buildSwitcherProjects(
        props.projectGroups.filter((group) => !group.archived),
        readListedThreads(registry)
          .map((thread) => ({
            key: threadKeyOf(thread),
            projectId: projectOfThread(thread),
            recentUse: recentUseOf(thread),
            thread,
          }))
          .filter(({ key }) => openable.has(key)),
      ),
    };
  });
  const [selection, setSelection] = useState(() => initialSwitcherSelection(projects, currentKey));
  const selectedProject = projects[selection.project];
  const threads = selectedProject?.threads ?? [];
  const onProjects = selection.column === "projects";

  const choose = (threadIndex: number) => {
    if (selectedProject === undefined) return;
    props.onOpen(selectedProject.projectKey, threads[threadIndex]?.key ?? null);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const move = {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: rtl ? "threads" : "projects",
      ArrowRight: rtl ? "projects" : "threads",
    } as const;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) choose(selection.thread);
    } else if (event.key in move) {
      event.preventDefault();
      const next = move[event.key as keyof typeof move];
      setSelection((current) => moveSwitcherSelection(projects, current, next));
    }
  };

  return (
    <CommandDialogPopup
      aria-label={gt`Projects and threads`}
      className="h-105 max-w-3xl overflow-hidden"
      data-testid="project-thread-switcher"
      onKeyDown={onKeyDown}
    >
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div
          ref={onProjects ? focusNode : undefined}
          role="listbox"
          tabIndex={onProjects ? 0 : -1}
          aria-label={gt`Projects`}
          aria-activedescendant={
            selectedProject ? `${listId}-project-${selection.project}` : undefined
          }
          className="min-h-0 overflow-y-auto overscroll-contain border-e border-border/60 p-2 outline-none"
        >
          {projects.map(({ project, projectKey }, index) => {
            const selected = index === selection.project;
            return (
              <div
                key={projectKey}
                id={`${listId}-project-${index}`}
                ref={selected ? scrollIntoView : undefined}
                role="option"
                aria-selected={selected}
                className={cn(ROW_CLASS, rowTone(selected, onProjects))}
                onClick={() => setSelection({ column: "projects", project: index, thread: 0 })}
              >
                <ProjectFavicon project={project} className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate" dir={textDirection(project.displayName)}>
                  {project.displayName}
                </span>
              </div>
            );
          })}
        </div>
        <div
          ref={onProjects ? undefined : focusNode}
          role="listbox"
          tabIndex={onProjects ? -1 : 0}
          aria-label={gt`Threads`}
          aria-activedescendant={
            threads.length > 0 ? `${listId}-thread-${selection.thread}` : undefined
          }
          className="min-h-0 overflow-y-auto overscroll-contain p-2 outline-none"
        >
          {threads.map(({ key, thread }, index) => (
            <SwitcherThreadRow
              key={key}
              id={`${listId}-thread-${index}`}
              threadKey={key}
              thread={thread}
              now={now}
              current={key === currentKey}
              selected={index === selection.thread}
              active={!onProjects}
              providerEntries={
                providerEntriesByEnvironment.get(thread.environmentId) ?? EMPTY_PROVIDER_ENTRIES
              }
              onChoose={() => choose(index)}
            />
          ))}
          {threads.length === 0 ? (
            <p className="px-2 py-1.5 text-muted-foreground text-sm">
              <T>No threads in this project</T>
            </p>
          ) : null}
        </div>
      </div>
      <CommandFooter>
        <span className="min-w-0 flex-1 truncate font-normal text-xs" dir="ltr">
          {selectedProject?.project.workspaceRoot}
        </span>
        <div className="flex shrink-0 items-center gap-3 text-xs">
          <KbdGroup>
            <Kbd>←</Kbd>
            <Kbd>→</Kbd>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
          </KbdGroup>
          <KbdGroup>
            <Kbd>↵</Kbd>
            <span>
              <T context="verb, button">Open</T>
            </span>
          </KbdGroup>
          <KbdGroup>
            <Kbd>Esc</Kbd>
            <span>
              <T context="verb, button">Close</T>
            </span>
          </KbdGroup>
        </div>
      </CommandFooter>
    </CommandDialogPopup>
  );
}

function SwitcherThreadRow(props: {
  readonly id: string;
  readonly threadKey: string;
  readonly thread: EnvironmentThreadShell;
  readonly now: string;
  readonly current: boolean;
  readonly selected: boolean;
  readonly active: boolean;
  readonly providerEntries: ReadonlyMap<string, SidebarProviderEntry>;
  readonly onChoose: () => void;
}) {
  const { thread, selected } = props;
  const gt = useGT();
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[props.threadKey],
  );
  const { status, topStatus } = resolveSidebarThreadStatus(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
    threadWokeAt(thread, { now: props.now }),
    gt,
  );
  return (
    <div
      id={props.id}
      ref={selected ? scrollIntoView : undefined}
      role="option"
      aria-selected={selected}
      className={cn(ROW_CLASS, rowTone(selected, props.active))}
      onClick={props.onChoose}
    >
      <SidebarProviderStack thread={thread} providerEntryByInstanceId={props.providerEntries} />
      <span className="min-w-0 flex-1 truncate" dir={textDirection(thread.title)}>
        {thread.title}
      </span>
      <span className="flex shrink-0 items-center text-muted-foreground text-xs tabular-nums">
        {topStatus ? (
          <ThreadTopStatusLabel topStatus={topStatus} status={status} thread={thread} />
        ) : props.current ? (
          gt({ context: "the thread you are on now" })`Current`
        ) : (
          <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
        )}
      </span>
    </div>
  );
}
