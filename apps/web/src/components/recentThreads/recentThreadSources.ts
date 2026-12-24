import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { threadSearchRecency } from "@t3tools/client-runtime/state/thread-search";
import { movedThreadCopyKeys } from "@t3tools/client-runtime/state/threads";
import { threadRecentUse } from "@t3tools/shared/paletteSearch";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { environmentThreadShells } from "../../state/threads";

export const threadKeyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

// Not `threadSearchSubject`: its cache holds one subject per shell, the palette's.
export const recentUseOf = (thread: EnvironmentThreadShell) =>
  threadRecentUse(threadSearchRecency(thread));

// Closed popups can stay mounted, so only open ones count.
export const OPEN_MODAL_SELECTOR =
  '[data-slot="dialog-popup"][data-open],[data-slot="media-dialog-popup"][data-open],[data-slot="alert-dialog-popup"][data-open],[data-slot="sheet-popup"][data-open]';

/** Persisted, non-archived, non-hidden, non-moved threads (includes subagents opened in main view). */
export function readOpenableThreadKeys(registry: AtomRegistry.AtomRegistry): ReadonlySet<string> {
  const active = registry
    .get(environmentThreadShells.visibleThreadShellsAtom)
    .filter((t) => t.archivedAt === null);
  const moved = movedThreadCopyKeys(active);
  return new Set(
    active
      .filter((t) => !moved.has(threadKey(scopeThreadRef(t.environmentId, t.id))))
      .map(threadKeyOf),
  );
}

/** The threads the sidebar can list, in no particular order. */
export const readListedThreads = (registry: AtomRegistry.AtomRegistry) =>
  registry.get(environmentThreadShells.liveNavigationThreadShellsAtom);
