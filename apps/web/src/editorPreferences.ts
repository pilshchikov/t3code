import {
  AuthOrchestrationOperateScope,
  EnvironmentAuthorizationError,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { EDITORS, EditorId, type LaunchEditorInput } from "@t3tools/contracts/editor";
import {
  mapAtomCommandResult,
  type AtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { parseFileUrlHref, splitFilePathPosition } from "@t3tools/shared/fileLinks";
import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages, msg } from "gt-react";
import { getLocalStorageItem, setLocalStorageItem, useLocalStorage } from "./hooks/useLocalStorage";
import { markedTextEnglish, type MarkedText } from "@t3tools/client-runtime/errors";
import { shellEnvironment } from "./state/shell";
import { useAtomCommand } from "./state/use-atom-command";
import { readEnvironmentScope } from "./state/session";
import { getClientSettings, updateClientSettings, useClientSettings } from "./hooks/useSettings";

const LAST_EDITOR_KEY = "t3code:last-editor";

export class PreferredEditorEnvironmentRequiredError extends Schema.TaggedError<PreferredEditorEnvironmentRequiredError>()(
  "PreferredEditorEnvironmentRequiredError",
  {
    targetPath: Schema.String,
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg`Cannot open ${{ targetPath: this.targetPath }} because no environment is selected.`,
    ];
  }
}

export class PreferredEditorUnavailableError extends Schema.TaggedError<PreferredEditorUnavailableError>()(
  "PreferredEditorUnavailableError",
  {
    environmentId: EnvironmentId,
    targetPath: Schema.String,
    availableEditorIds: Schema.Array(EditorId),
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg`No available editor can open ${{ targetPath: this.targetPath }} in environment ${{ environmentId: this.environmentId }}.`,
    ];
  }
}

function chooseEditor(
  availableEditors: readonly EditorId[],
  preferred: EditorId,
  stored: EditorId | null,
  hasCustom: boolean,
): EditorId | null {
  const available = new Set(availableEditors.filter((id) => id !== "custom" || hasCustom));
  if (available.has(preferred)) return preferred;
  if (stored && available.has(stored)) return stored;
  return EDITORS.find((editor) => available.has(editor.id))?.id ?? null;
}

export function editorLaunchInput(
  cwd: string,
  editor: EditorId,
  projectRoot?: string,
): LaunchEditorInput {
  const customCommand = getClientSettings().customEditorCommand;
  return {
    cwd,
    editor,
    ...(projectRoot ? { projectRoot } : {}),
    ...(editor === "custom" && customCommand ? { customCommand } : {}),
  };
}

export function usePreferredEditor(availableEditors: ReadonlyArray<EditorId>) {
  const [lastEditor, setLastEditor] = useLocalStorage(LAST_EDITOR_KEY, null, EditorId);

  const preferredEditor = useClientSettings((settings) => settings.preferredEditor);
  const customCommand = useClientSettings((settings) => settings.customEditorCommand);
  const effectiveEditor = chooseEditor(
    availableEditors,
    preferredEditor,
    lastEditor,
    customCommand !== null,
  );
  const setPreferredEditor = (editor: EditorId | null) => {
    setLastEditor(editor);
    void updateClientSettings({ preferredEditor: editor ?? "openidea" });
  };
  return [effectiveEditor, setPreferredEditor] as const;
}

function resolvePreferredEditor(availableEditors: readonly EditorId[]): EditorId | null {
  const settings = getClientSettings();
  let stored: EditorId | null = null;
  try {
    stored = getLocalStorageItem(LAST_EDITOR_KEY, EditorId);
  } catch (error) {
    console.warn("Could not read the preferred editor.", error);
  }
  const editor = chooseEditor(
    availableEditors,
    settings.preferredEditor,
    stored,
    settings.customEditorCommand !== null,
  );
  return editor ?? null;
}

export function useOpenInPreferredEditor(
  environmentId: EnvironmentId | null,
  availableEditors: readonly EditorId[],
  projectRoot?: string,
) {
  const m = useMessages();
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, {
    reportFailure: false,
  });
  type OpenInEditorError = AtomCommandFailure<Awaited<ReturnType<typeof openInEditor>>>;

  return async (
    targetPath: string,
    options?: { readonly exactPath?: boolean },
  ): Promise<
    AtomCommandResult<
      EditorId,
      | OpenInEditorError
      | PreferredEditorEnvironmentRequiredError
      | PreferredEditorUnavailableError
      | EnvironmentAuthorizationError
    >
  > => {
    if (environmentId === null) {
      return AsyncResult.failure(
        Cause.fail(
          new PreferredEditorEnvironmentRequiredError({
            targetPath,
          }),
        ),
      );
    }
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) {
      return AsyncResult.failure(
        Cause.fail(
          new EnvironmentAuthorizationError({
            requiredScope: AuthOrchestrationOperateScope,
            message: m(msg("This connection cannot open an editor on this environment.")),
          }),
        ),
      );
    }
    const editor = resolvePreferredEditor(availableEditors);
    if (!editor) {
      return AsyncResult.failure(
        Cause.fail(
          new PreferredEditorUnavailableError({
            environmentId,
            targetPath,
            availableEditorIds: availableEditors,
          }),
        ),
      );
    }
    if (editor === "custom" && !readEnvironmentScope(environmentId, AuthTerminalOperateScope)) {
      return AsyncResult.failure(
        Cause.fail(
          new EnvironmentAuthorizationError({
            requiredScope: AuthTerminalOperateScope,
            message: "This connection cannot run custom commands on this environment.",
          }),
        ),
      );
    }
    try {
      setLocalStorageItem(LAST_EDITOR_KEY, editor, EditorId);
    } catch (error) {
      console.warn("Could not save the preferred editor.", error);
    }
    const uri = /^file:\/\//iu.test(targetPath) ? parseFileUrlHref(targetPath) : null;
    const { line, column } = uri ? splitFilePathPosition("", uri.hash) : {};
    const result = await openInEditor({
      environmentId,
      input: {
        ...editorLaunchInput(
          uri ? safeDecodeURIComponent(uri.path) : targetPath,
          editor,
          projectRoot,
        ),
        ...(uri ? { position: { line, column } } : options?.exactPath ? { position: {} } : {}),
      },
    });
    return mapAtomCommandResult(result, () => editor);
  };
}
