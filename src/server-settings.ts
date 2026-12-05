import { z } from "zod";
import type { ServerContext } from "./server-context";
import { sidebarSettingsSchema } from "./contract";
import { MINUTES_PER_DAY } from "./auto-settle";
import {
  autoSettleAfterMinutesOf,
  DEFAULT_SIDEBAR_SETTINGS,
  threadDisplayOf,
  type SidebarSettingsValues,
} from "./sidebar-settings-values";

// Derive each field's fallback from the shared defaults. Adding a setting
// needs no repository change, and one invalid field cannot discard others.
const storedSettingsSchema = z.object(
  Object.fromEntries(
    Object.entries(sidebarSettingsSchema.shape).map(([key, schema]) => [
      key,
      (schema as z.ZodType).catch(DEFAULT_SIDEBAR_SETTINGS[key as keyof SidebarSettingsValues]),
    ]),
  ),
);

// Whether the plugin already had sidebar data when a migration runs. A new
// install has empty tables then, so it gets the new default.
const HAD_SIDEBAR_DATA = `EXISTS (SELECT 1 FROM thread_lifecycle)
       OR EXISTS (SELECT 1 FROM inbox_order)
       OR EXISTS (SELECT 1 FROM project_icons)
       OR EXISTS (SELECT 1 FROM project_colors)
       OR EXISTS (SELECT 1 FROM title_recovery_attempts)
       OR EXISTS (SELECT 1 FROM sidebar_settings WHERE settings_json IS NOT NULL)`;

// Settling finished pull requests became opt-in. Installs that already had
// sidebar data keep it on until they save their own settings.
export const INSTALL_DEFAULTS_MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS install_defaults (name TEXT PRIMARY KEY)`,
  `INSERT OR IGNORE INTO install_defaults (name)
   SELECT 'settle-finished-pull-requests'
    WHERE ${HAD_SIDEBAR_DATA}`,
];

// The default settle wait became one day. Installs that already had sidebar
// data keep seven days until they save their own settings, so an upgrade
// never settles threads that were idle between one and seven days.
export const SEVEN_DAY_SETTLE_DEFAULT_MIGRATION = `INSERT OR IGNORE INTO install_defaults (name)
   SELECT 'settle-after-seven-days'
    WHERE ${HAD_SIDEBAR_DATA}`;

export async function createServerSettings(ctx: ServerContext) {
  const hasInstallDefault = (name: string) =>
    ctx.db.prepare(`SELECT 1 FROM install_defaults WHERE name = ?`).get(name) !== undefined;
  const defaults: SidebarSettingsValues = {
    ...DEFAULT_SIDEBAR_SETTINGS,
    ...(hasInstallDefault("settle-finished-pull-requests") ? { autoSettleOnMerge: true } : {}),
    ...(hasInstallDefault("settle-after-seven-days") ? { autoSettleAfterMinutes: 7 * MINUTES_PER_DAY } : {}),
  };

  const readSidebarSettings = (): SidebarSettingsValues => {
    const row = ctx.db.prepare("SELECT settings_json FROM sidebar_settings WHERE id = 1").get() as
      | { settings_json: string | null }
      | undefined;
    if (row?.settings_json == null) return { ...defaults };
    try {
      const stored: unknown = JSON.parse(row.settings_json);
      if (stored === null || typeof stored !== "object" || Array.isArray(stored)) {
        throw new Error("Expected a JSON object");
      }
      // Merge defaults before parsing so older JSON also covers new fields.
      // Thread display falls back to the old switch, not the default, and the
      // settle wait falls back to the whole days older versions saved.
      const threadDisplay = threadDisplayOf(stored);
      return sidebarSettingsSchema.parse(
        storedSettingsSchema.parse({
          ...defaults,
          ...stored,
          autoSettleAfterMinutes: autoSettleAfterMinutesOf(stored) ?? defaults.autoSettleAfterMinutes,
          threadDisplay,
          compactWorkingThreads: threadDisplay !== "full",
        }),
      );
    } catch (error) {
      ctx.bb.log.warn(
        `Could not parse sidebar_settings.settings_json; using defaults: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { ...defaults };
    }
  };

  const writeSidebarSettings = (values: SidebarSettingsValues): void => {
    ctx.db.prepare("UPDATE sidebar_settings SET settings_json = ? WHERE id = 1").run(JSON.stringify(values));
  };

  // Older versions saved the settle wait in whole days. Rewrite it as minutes
  // once; readSidebarSettings converts the old key and drops it.
  const storedJson = (
    ctx.db.prepare("SELECT settings_json FROM sidebar_settings WHERE id = 1").get() as
      | { settings_json: string | null }
      | undefined
  )?.settings_json;
  if (storedJson != null) {
    try {
      const stored: unknown = JSON.parse(storedJson);
      if (
        stored !== null &&
        typeof stored === "object" &&
        "autoSettleAfterDays" in stored &&
        !("autoSettleAfterMinutes" in stored)
      ) {
        writeSidebarSettings(readSidebarSettings());
      }
    } catch {
      // readSidebarSettings already reports unreadable JSON and uses defaults.
    }
  }

  const hasStoredSidebarSettings =
    ctx.db.prepare(`SELECT 1 FROM sidebar_settings WHERE id = 1 AND settings_json IS NOT NULL`).get() !== undefined;
  if (!hasStoredSidebarSettings) {
    try {
      const legacy = await ctx.bb.sdk.plugins.getSettings({
        pluginId: ctx.bb.pluginId,
      });
      const values = legacy.values;
      const hasLegacyValues = [
        "snoozePresets",
        "inactiveThreadsEnabled",
        "inactiveAfterHours",
        "showRunningChildrenWhenCollapsed",
        "autoSettleInactive",
        "autoSettleAfterDays",
        "autoSettleOnMerge",
        "autoSettleKeepPullRequests",
      ].some((key) => key in values);
      const migrated = sidebarSettingsSchema.safeParse({
        ...defaults,
        snoozePresets:
          typeof values.snoozePresets === "string" ? values.snoozePresets : DEFAULT_SIDEBAR_SETTINGS.snoozePresets,
        inactiveThreadsEnabled:
          typeof values.inactiveThreadsEnabled === "boolean"
            ? values.inactiveThreadsEnabled
            : DEFAULT_SIDEBAR_SETTINGS.inactiveThreadsEnabled,
        inactiveAfterHours:
          typeof values.inactiveAfterHours === "string"
            ? Number(values.inactiveAfterHours)
            : DEFAULT_SIDEBAR_SETTINGS.inactiveAfterHours,
        showRunningChildrenWhenCollapsed:
          typeof values.showRunningChildrenWhenCollapsed === "boolean"
            ? values.showRunningChildrenWhenCollapsed
            : DEFAULT_SIDEBAR_SETTINGS.showRunningChildrenWhenCollapsed,
        autoSettleInactive:
          typeof values.autoSettleInactive === "boolean"
            ? values.autoSettleInactive
            : DEFAULT_SIDEBAR_SETTINGS.autoSettleInactive,
        autoSettleAfterMinutes:
          typeof values.autoSettleAfterDays === "string"
            ? Number(values.autoSettleAfterDays) * MINUTES_PER_DAY
            : defaults.autoSettleAfterMinutes,
        autoSettleKeepPullRequests:
          typeof values.autoSettleKeepPullRequests === "boolean"
            ? values.autoSettleKeepPullRequests
            : defaults.autoSettleKeepPullRequests,
        autoSettleOnMerge:
          typeof values.autoSettleOnMerge === "boolean" ? values.autoSettleOnMerge : defaults.autoSettleOnMerge,
      });
      if (hasLegacyValues && migrated.success) {
        writeSidebarSettings(migrated.data);
      }
    } catch {
      // A new install has no previous settings generation to migrate.
    }
  }

  return { readSidebarSettings, writeSidebarSettings };
}
