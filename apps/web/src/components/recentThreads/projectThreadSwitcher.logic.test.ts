import { assert, describe, it } from "vite-plus/test";

import {
  buildSwitcherProjects,
  initialSwitcherSelection,
  moveSwitcherSelection,
} from "./projectThreadSwitcher.logic";

const project = (projectKey: string, ...ids: string[]) => ({
  projectKey,
  memberProjectRefs: ids.map((projectId) => ({ environmentId: "env", projectId })),
});
const thread = (key: string, projectId: string, recentUse: number) => ({
  key,
  projectId: `env:${projectId}`,
  recentUse,
});
const projects = buildSwitcherProjects(
  [project("empty", "e"), project("old", "o"), project("both", "m1", "m2")],
  [thread("o1", "o", 1), thread("m1", "m1", 5), thread("m2", "m2", 9), thread("m3", "m1", 2)],
);

describe("project and thread switcher", () => {
  it("orders projects and threads by last use, across a project's machines", () => {
    assert.deepEqual(
      projects.map((entry) => [entry.projectKey, entry.threads.map(({ key }) => key)]),
      [
        ["both", ["m2", "m1", "m3"]],
        ["old", ["o1"]],
        ["empty", []],
      ],
    );
  });

  it("starts at the thread to go back to", () => {
    assert.deepEqual(initialSwitcherSelection(projects, "m2"), {
      column: "threads",
      project: 0,
      thread: 1,
    });
    assert.equal(initialSwitcherSelection(projects, "o1").project, 1);
    assert.equal(initialSwitcherSelection(projects, null).thread, 0);
  });

  it("moves within a column, wraps, and restarts the threads of another project", () => {
    const start = initialSwitcherSelection(projects, "m2");
    assert.equal(moveSwitcherSelection(projects, { ...start, thread: 2 }, "down").thread, 0);
    const left = moveSwitcherSelection(projects, start, "projects");
    const old = moveSwitcherSelection(projects, left, "down");
    assert.deepEqual(old, { column: "projects", project: 1, thread: 0 });
    assert.equal(moveSwitcherSelection(projects, old, "threads").column, "threads");
    const empty = moveSwitcherSelection(projects, left, "up");
    assert.equal(empty.project, 2);
    assert.equal(moveSwitcherSelection(projects, empty, "threads").column, "projects");
  });
});
