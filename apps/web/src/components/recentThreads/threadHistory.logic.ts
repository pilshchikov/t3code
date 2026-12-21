export const THREAD_HISTORY_LIMIT = 10;

export interface ThreadHistory {
  /** Oldest first, each thread once. */
  readonly entries: readonly string[];
  readonly index: number;
  /** Threads stepped to whose routes have not all been reported yet. */
  readonly pending: readonly string[];
}

export const EMPTY_THREAD_HISTORY: ThreadHistory = { entries: [], index: -1, pending: [] };

export function recordHistoryVisit(history: ThreadHistory, key: string): ThreadHistory {
  if (history.entries[history.index] === key) {
    return history.pending.length === 0 ? history : { ...history, pending: [] };
  }
  // Quick steps report the routes they passed through after the history already moved on.
  if (history.pending.includes(key)) return history;
  const entries = [...history.entries.filter((entry) => entry !== key), key].slice(
    -THREAD_HISTORY_LIMIT,
  );
  return { entries, index: entries.length - 1, pending: [] };
}

interface StepOptions {
  readonly direction: "back" | "forward";
  readonly openable: ReadonlySet<string>;
  /** False while another page, such as Settings, covers the current thread. */
  readonly onCurrent: boolean;
  /** Recent threads, latest first, that extend a history shorter than the limit. */
  readonly older: () => readonly string[];
}

/** The history after the step, or null when there is nowhere to go. */
export function stepThreadHistory(
  history: ThreadHistory,
  options: StepOptions,
): ThreadHistory | null {
  const { direction, openable } = options;
  const current = history.entries[history.index];
  let entries = history.entries.filter((entry) => openable.has(entry));
  const before = history.entries
    .slice(0, Math.max(0, history.index))
    .filter((entry) => openable.has(entry)).length;
  const currentOpenable = current !== undefined && openable.has(current);
  const back = currentOpenable && !options.onCurrent ? before : before - 1;
  const forward = currentOpenable ? before + 1 : before;
  let index = direction === "back" ? back : forward;
  if (index < 0 && entries.length < THREAD_HISTORY_LIMIT) {
    const older = options.older().find((key) => openable.has(key) && !entries.includes(key));
    if (older !== undefined) {
      entries = [older, ...entries];
      index = 0;
    }
  }
  const target = entries[index];
  if (target === undefined) return null;
  return { entries, index, pending: [...history.pending, target] };
}
