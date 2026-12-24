import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectEntry } from "@t3tools/contracts/project";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { COMPOSER_MENTION_DRAG_TYPE } from "~/components/chat/composerMentionDrag";
import { RightPanelSheet } from "~/components/RightPanelSheet";
import { dismissContextMenu } from "~/contextMenuFallback";
import { isMacPlatform } from "~/lib/utils";
import { act, render } from "../../../test/render";
import FileBrowserPanel from "./FileBrowserPanel";
import { dispatchPreviewAction } from "../preview/previewActionBus";

const entries: readonly ProjectEntry[] = [
  { path: "src", kind: "directory" },
  { path: "README.md", kind: "file" },
];
const loadingDirectories: ReadonlySet<string> = new Set();
const directory = {
  data: { entries, truncated: false },
  entries,
  load: () => Promise.resolve(),
  refresh: () => {},
  ready: true,
  error: null,
  isPending: false,
  loadingDirectories,
};
const pathSearch = {
  entries: [] as readonly ProjectEntry[],
  isPending: false,
  error: null,
  truncated: false,
  refresh: () => {},
};

vi.mock("./projectFilesQueryState", () => ({
  useProjectEntriesQuery: () => directory,
  useProjectDirectoryListings: () => new Map(),
}));
vi.mock("./gitChangesState", () => ({
  useGitDetailedStatus: () => ({ data: null, isPending: false, error: null, refresh: () => {} }),
}));
vi.mock("~/state/queries", () => ({ useProjectPathSearch: () => pathSearch }));
vi.mock("~/fileContextMenu", () => ({
  useFileContextMenu: () => ({ buildItems: () => [], activate: () => Promise.resolve() }),
}));
const downloadFile = vi.fn();
vi.mock("./useFileDownload", () => ({ useFileDownload: () => downloadFile }));
const contextMenuChoice = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("~/localApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/localApi")>();
  return {
    ...actual,
    readLocalApi: () =>
      contextMenuChoice.value === null
        ? actual.readLocalApi()
        : ({ contextMenu: { show: async () => contextMenuChoice.value } } as never),
  };
});
vi.mock("~/hooks/useWorkspaceMutationRefresh", () => ({ useWorkspaceMutationRefresh: () => {} }));

function findTreeRow(path: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
}

function withSearchResults(results: readonly ProjectEntry[]): Disposable {
  pathSearch.entries = results;
  return { [Symbol.dispose]: () => (pathSearch.entries = []) };
}

function chooseContextMenuItem(id: string): Disposable {
  contextMenuChoice.value = id;
  return { [Symbol.dispose]: () => (contextMenuChoice.value = null) };
}

function openContextMenu(row: HTMLElement) {
  row.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: 10,
      clientY: 10,
    }),
  );
}

describe("FileBrowserPanel", () => {
  it("copies with the pointer and returns to the row after keyboard dismissal", async () => {
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />,
    );
    using _menu = { [Symbol.dispose]: () => dismissContextMenu() };
    using clipboard = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await vi.waitFor(() => expect(findTreeRow("README.md")).not.toBeNull());
    findTreeRow("README.md")!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        composed: true,
        button: 2,
      }),
    );
    const action = page.getByRole("menuitem", { name: "Copy mention", exact: true });
    await expect.element(action).toBeVisible();
    await userEvent.click(action);
    await vi.waitFor(() => expect(clipboard).toHaveBeenCalledWith("[README.md](README.md)"));

    const row = findTreeRow("README.md")!;
    await userEvent.keyboard("{Tab}");
    row.focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await expect.element(action).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect((row.getRootNode() as ShadowRoot).activeElement).toBe(row));
  });

  it("dragging a file row carries a composer mention without opening it, and dragend releases it", async () => {
    const onOpenFile = vi.fn();
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={onOpenFile}
        workspaceMutationId={null}
      />,
    );
    await vi.waitFor(() => expect(findTreeRow("README.md")).not.toBeNull());
    const row = findTreeRow("README.md")!;

    const dataTransfer = new DataTransfer();
    row.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, cancelable: true, composed: true, dataTransfer }),
    );
    // Clicks during a drag must not open a preview.
    row.click();

    expect(dataTransfer.getData(COMPOSER_MENTION_DRAG_TYPE)).toContain("README.md");
    expect(onOpenFile).not.toHaveBeenCalled();

    row.dispatchEvent(new DragEvent("dragend", { bubbles: true, composed: true, dataTransfer }));

    row.click();
    await vi.waitFor(() => expect(onOpenFile).toHaveBeenCalledTimes(1));

    // The selection stays put, so reopening the selected file must not depend on a selection change.
    row.click();
    await vi.waitFor(() => expect(onOpenFile).toHaveBeenCalledTimes(2));
  });

  it("opens a file under a folder literally named ~ as a workspace-relative path", async () => {
    using _results = withSearchResults([
      { path: "~", kind: "directory" },
      { path: "~/notes.txt", kind: "file" },
    ]);
    const onOpenFile = vi.fn();
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files-tilde")}
        cwd="/repo-tilde"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={onOpenFile}
        workspaceMutationId={null}
      />,
    );
    const search = page.getByRole("searchbox", { name: "Search repo files" });
    await userEvent.type(search, "notes");
    await vi.waitFor(() => expect(findTreeRow("~/notes.txt")).not.toBeNull());
    findTreeRow("~/notes.txt")!.click();

    await vi.waitFor(() => expect(onOpenFile).toHaveBeenCalledWith("./~/notes.txt"));
  });

  it("Cmd/Ctrl+F focuses the file search on a non-Latin keyboard layout", async () => {
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo-find-shortcut-layout"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />,
    );
    const refresh = page.getByRole("button", { name: "Refresh workspace files" });
    await expect.element(refresh).toBeVisible();
    refresh.element().focus();

    const isMac = isMacPlatform(navigator.platform);
    // A Russian layout's physical F key reports "а".
    refresh.element().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "а",
        code: "KeyF",
        metaKey: isMac,
        ctrlKey: !isMac,
        bubbles: true,
        cancelable: true,
      }),
    );

    await expect.element(page.getByRole("searchbox", { name: "Search repo files" })).toHaveFocus();
  });

  it("downloads a file under a folder literally named ~ as a workspace-relative path", async () => {
    using _results = withSearchResults([
      { path: "~", kind: "directory" },
      { path: "~/notes.txt", kind: "file" },
      { path: "README.md", kind: "file" },
    ]);
    using _choice = chooseContextMenuItem("download");
    downloadFile.mockClear();
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files-tilde-download")}
        cwd="/repo-tilde"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />,
    );
    const search = page.getByRole("searchbox", { name: "Search repo files" });
    await userEvent.type(search, "notes");
    await vi.waitFor(() => expect(findTreeRow("~/notes.txt")).not.toBeNull());
    openContextMenu(findTreeRow("~/notes.txt")!);
    await vi.waitFor(() =>
      expect(downloadFile).toHaveBeenCalledWith("/repo-tilde", "./~/notes.txt"),
    );

    await userEvent.fill(search, "README");
    await vi.waitFor(() => expect(findTreeRow("README.md")).not.toBeNull());
    openContextMenu(findTreeRow("README.md")!);
    await vi.waitFor(() => expect(downloadFile).toHaveBeenCalledWith("/repo-tilde", "README.md"));
  });

  it("mod+f from a tree row, or the panel find command, focuses the file search", async () => {
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
        answersPanelFind
      />,
    );
    await vi.waitFor(() => expect(findTreeRow("README.md")).not.toBeNull());
    findTreeRow("README.md")!.focus();

    const modifier = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    await userEvent.keyboard(`{${modifier}>}f{/${modifier}}`);

    const search = page.getByRole("searchbox", { name: "Search repo files" });
    await expect.element(search).toHaveFocus();

    (search.element() as HTMLElement).blur();
    dispatchPreviewAction("find");
    await expect.element(search).toHaveFocus();
  });

  it("Escape in the file search clears it without closing the panel sheet", async () => {
    const onCloseSheet = vi.fn();
    await using _screen = await render(
      <RightPanelSheet animationDurationMs={0} open onClose={onCloseSheet}>
        <FileBrowserPanel
          environmentId={EnvironmentId.make("env-files")}
          cwd="/repo"
          projectName="repo"
          selectedPath={null}
          selectedPathRevealId={0}
          onOpenFile={() => {}}
          workspaceMutationId={null}
        />
      </RightPanelSheet>,
    );
    const search = page.getByRole("searchbox", { name: "Search repo files" });
    await userEvent.fill(search, "read");
    for (const composition of [
      { key: "Escape", isComposing: true, keyCode: 27 },
      { key: "Escape", isComposing: false, keyCode: 229 },
    ]) {
      // Safari ends the composition just before the Escape keydown.
      await act(() => {
        search.element().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
        search
          .element()
          .dispatchEvent(new KeyboardEvent("keydown", { ...composition, bubbles: true }));
      });
      await expect.element(search).toHaveValue("read");
    }
    expect(search.element().getAttribute("type")).toBe("text");

    await userEvent.keyboard("{Escape}");
    await expect.element(search).toHaveValue("");
    await expect.element(search).toHaveFocus();
    await act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", repeat: true, bubbles: true }),
      );
    });
    expect(onCloseSheet).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(onCloseSheet).toHaveBeenCalledOnce());
  });
});
