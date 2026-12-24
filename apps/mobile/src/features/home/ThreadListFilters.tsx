import { useGT } from "gt-react-native";
import { Pressable, ScrollView } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Chip } from "../../components/ui/Chip";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HomeListFilterMenuEnvironment } from "./home-list-filter-menu";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { AppText } from "../../components/ui/AppText";
import { findHomeProjectScope, type HomeProjectScope } from "./homeThreadList";
import type { ProjectNavigationMode } from "./ProjectNavigationPanel";

export function ThreadListFilters(props: {
  readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
  readonly projects: ReadonlyArray<HomeProjectScope>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedProjectKey: string | null;
  readonly onOpen: (mode: ProjectNavigationMode) => void;
  readonly onReset: () => void;
  readonly selectionActive?: boolean;
  readonly onToggleSelectionMode?: () => void;
  readonly gutter: number;
}) {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
  const environment = props.environments.find(
    (item) => item.environmentId === props.selectedEnvironmentId,
  );
  const scope = findHomeProjectScope(props.projects, props.selectedProjectKey);
  const project = scope?.representative;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -props.gutter, overflow: "visible" }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10, gap: 8 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Choose environment`}
        onPress={() => props.onOpen("environments")}
        className="min-h-11 flex-row items-center gap-2 rounded-xl border border-border bg-input px-3"
      >
        <SymbolView
          name={environment?.icon ?? "desktopcomputer"}
          size={15}
          tintColorClassName="accent-foreground-muted"
        />
        <AppText className="text-sm" numberOfLines={1}>
          {environment?.label ?? gt`All environments`}
        </AppText>
        <SymbolView name="chevron.down" size={10} tintColorClassName="accent-foreground-muted" />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Choose project`}
        accessibilityHint={gt`You can also swipe right from the left edge`}
        onPress={() => props.onOpen("projects")}
        className="min-h-11 flex-row items-center gap-2 rounded-xl border border-border bg-input px-3"
      >
        {project && scope ? (
          <ProjectFavicon
            environmentId={project.environmentId}
            projectTitle={scope.title}
            workspaceRoot={project.workspaceRoot}
            faviconPath={project.faviconPath}
            projectIcon={project.projectIcon}
            size={20}
          />
        ) : (
          <SymbolView name="sidebar.left" size={16} tintColorClassName="accent-foreground-muted" />
        )}
        <AppText className="text-sm" numberOfLines={1}>
          {scope?.title ?? gt`All projects`}
        </AppText>
      </Pressable>
      {props.selectedEnvironmentId !== null || props.selectedProjectKey !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Reset thread filters`}
          onPress={props.onReset}
          className="min-h-11 min-w-11 items-center justify-center"
        >
          <SymbolView
            name="xmark.circle.fill"
            size={18}
            tintColorClassName="accent-foreground-muted"
          />
        </Pressable>
      ) : null}
      {props.onToggleSelectionMode ? (
        <Chip
          label={gt({ context: "verb, enters multi-select mode for threads" })`Select`}
          accessibilityLabel={props.selectionActive ? gt`Cancel selection` : gt`Select threads`}
          icon="checkmark.circle"
          selected={props.selectionActive}
          glass
          colorScheme={themeAppearance}
          onPress={props.onToggleSelectionMode}
        />
      ) : null}
    </ScrollView>
  );
}
