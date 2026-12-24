import {
  AuthOrchestrationOperateScope,
  EnvironmentAuthorizationError,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { assert, beforeEach, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  settings: {} as typeof DEFAULT_CLIENT_SETTINGS,
  terminal: new Set<string>(),
  allowed: new Set<string>(),
  run: vi.fn(),
  getPreference: vi.fn(),
  setPreference: vi.fn(),
}));

vi.mock("./hooks/useSettings", () => ({
  getClientSettings: () => state.settings,
  useClientSettings: (select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => unknown) =>
    select(state.settings),
  updateClientSettings: vi.fn(),
}));
vi.mock("gt-react", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react")>();
  return { ...gt, useMessages: () => gt.mSource };
});
vi.mock("react", () => ({ useCallback: (callback: unknown) => callback }));
vi.mock("./state/shell", () => ({ shellEnvironment: { openInEditor: "openInEditor" } }));
vi.mock("./state/use-atom-command", () => ({ useAtomCommand: () => state.run }));
vi.mock("./state/session", () => ({
  readEnvironmentScope: (environmentId: string, scope: string) =>
    (scope === AuthOrchestrationOperateScope && state.allowed.has(environmentId)) ||
    (scope === AuthTerminalOperateScope && state.terminal.has(environmentId)),
}));
vi.mock("./hooks/useLocalStorage", () => ({
  getLocalStorageItem: state.getPreference,
  setLocalStorageItem: state.setPreference,
  useLocalStorage: vi.fn(),
}));

import { useOpenInPreferredEditor } from "./editorPreferences";

const primary = EnvironmentId.make("primary");
const secondary = EnvironmentId.make("secondary");

beforeEach(() => {
  state.settings = { ...DEFAULT_CLIENT_SETTINGS };
  state.allowed.clear();
  state.terminal.clear();
  state.run.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.getPreference.mockReset().mockReturnValue(null);
  state.setPreference.mockReset();
});

it("does not use another environment's grant or change preferences when denied", async () => {
  state.allowed.add(primary);
  const open = useOpenInPreferredEditor(secondary, ["vscode"]);
  const result = await open("/work/readme.md");
  assert(result._tag === "Failure");
  const error = Cause.squash(result.cause);
  expect(error).toBeInstanceOf(EnvironmentAuthorizationError);
  expect(error).toMatchObject({ requiredScope: AuthOrchestrationOperateScope });
  expect(state.run).not.toHaveBeenCalled();
  expect(state.getPreference).not.toHaveBeenCalled();
  expect(state.setPreference).not.toHaveBeenCalled();
});

it("uses OpenIDEA by default even with an older saved editor, and preserves a new explicit choice", async () => {
  state.allowed.add(primary);
  state.getPreference.mockReturnValue("vscode");
  const open = useOpenInPreferredEditor(primary, ["cursor", "vscode", "openidea"]);
  expect(await open("/work/project")).toMatchObject({ _tag: "Success", value: "openidea" });
  state.settings = { ...state.settings, preferredEditor: "vscode" };
  expect(await open("/work/readme.md:9:2")).toMatchObject({ _tag: "Success", value: "vscode" });
});
it("only selects a configured custom command and reads its latest arguments at invocation", async () => {
  state.allowed.add(primary);
  state.settings = { ...state.settings, preferredEditor: "custom" };
  const open = useOpenInPreferredEditor(primary, ["custom", "vscode"]);
  expect(await open("/work/project")).toMatchObject({ _tag: "Success", value: "vscode" });
  state.settings = {
    ...state.settings,
    customEditorCommand: { command: "/custom/editor", args: ["--file", "{path}"] },
  };
  expect((await open("/work/a b.md:9:2"))._tag).toBe("Failure");
  state.terminal.add(primary);
  expect(await open("/work/a b.md:9:2")).toMatchObject({ _tag: "Success", value: "custom" });
  expect(state.run).toHaveBeenLastCalledWith({
    environmentId: primary,
    input: {
      cwd: "/work/a b.md:9:2",
      editor: "custom",
      customCommand: state.settings.customEditorCommand,
    },
  });
});

it.each([
  ["file:///work/read%20me.md", "/work/read me.md", {}],
  ["file:///work/report.txt:12#L5C3", "/work/report.txt:12", { line: 5, column: 3 }],
])(
  "sends a plain exact path for %s to compatible and older servers",
  async (uri, cwd, position) => {
    state.allowed.add(secondary);
    const open = useOpenInPreferredEditor(secondary, ["vscode"]);
    await open(uri);
    expect(state.run).toHaveBeenCalledExactlyOnceWith({
      environmentId: secondary,
      input: { cwd, position, editor: "vscode" },
    });
  },
);

it("keeps a numeric colon suffix in an exact plain path", async () => {
  state.allowed.add(secondary);
  const open = useOpenInPreferredEditor(secondary, ["vscode"]);
  await open("/work/report.txt:12", { exactPath: true });
  expect(state.run).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { cwd: "/work/report.txt:12", position: {}, editor: "vscode" },
  });
});

it("opens a saved Devin preference", async () => {
  state.allowed.add(secondary);
  state.getPreference.mockReturnValue("devin");
  const open = useOpenInPreferredEditor(secondary, ["devin", "vscode", "file-manager"]);
  expect(await open("/work")).toMatchObject({ _tag: "Success", value: "devin" });
  expect(state.run).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { cwd: "/work", editor: "devin" },
  });
});
