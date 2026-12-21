import { assert, describe, it } from "vite-plus/test";

import {
  EMPTY_THREAD_HISTORY,
  recordHistoryVisit,
  stepThreadHistory,
  THREAD_HISTORY_LIMIT,
  type ThreadHistory,
} from "./threadHistory.logic";

const visit = (...keys: string[]) => keys.reduce(recordHistoryVisit, EMPTY_THREAD_HISTORY);
const step = (
  history: ThreadHistory,
  direction: "back" | "forward",
  options: { gone?: string[]; onCurrent?: boolean; older?: string[] } = {},
) =>
  stepThreadHistory(history, {
    direction,
    openable: new Set(
      [...history.entries, ...(options.older ?? [])].filter((key) => !options.gone?.includes(key)),
    ),
    onCurrent: options.onCurrent ?? true,
    older: () => options.older ?? [],
  });
const currentOf = (history: ThreadHistory | null) => history?.entries[history.index] ?? null;

describe("thread history", () => {
  it("keeps the last ten threads, each once", () => {
    const keys = Array.from({ length: 12 }, (_, index) => `t${index}`);
    const history = visit(...keys, "t5");
    assert.equal(history.entries.length, THREAD_HISTORY_LIMIT);
    assert.equal(history.entries[0], "t2");
    assert.equal(currentOf(history), "t5");
  });

  it("steps back and forward without reordering, also when routes report late", () => {
    const once = step(visit("a", "b", "c"), "back")!;
    const twice = step(once, "back")!;
    assert.equal(currentOf(twice), "a");
    const settled = recordHistoryVisit(recordHistoryVisit(twice, "b"), "a");
    assert.deepEqual(settled, { entries: ["a", "b", "c"], index: 0, pending: [] });
    assert.equal(step(settled, "back"), null);
    assert.equal(currentOf(step(settled, "forward")), "b");
  });

  it("returns to a covered thread and skips threads that are gone", () => {
    const history = visit("a", "b", "c");
    assert.equal(currentOf(step(history, "back", { onCurrent: false })), "c");
    assert.equal(currentOf(step(history, "back", { gone: ["b"] })), "a");
    assert.equal(currentOf(step(history, "back", { gone: ["c"], onCurrent: false })), "b");
  });

  it("continues into older threads after a restart", () => {
    const once = step(visit("a"), "back", { older: ["a", "x", "y"] })!;
    assert.deepEqual(once.entries, ["x", "a"]);
    const twice = step(once, "back", { older: ["a", "x", "y"] })!;
    assert.deepEqual(twice.entries, ["y", "x", "a"]);
  });
});
