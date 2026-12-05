import { useMemo } from "react";
import type { PluginSidebarThread, PluginThreadActionRegistration } from "@get-bb/plugin-sdk/app";
import { THREAD_ACTION_GROUPS, useSidebarThreads } from "./bb-sdk";
import { Icon } from "./components/Icon";
import { threadDisplayTitle } from "./inbox";

/** bb has no arrow-up-left glyph, so the plugin registers one. Icon names are shared across plugins. */
export const PARENT_ICON = "ThreadInboxParent";

export function ParentIcon({ className }: { className?: string }) {
  return <Icon name="ArrowUpLeft" className={className} aria-hidden />;
}

/** Characters of the parent's title the button keeps before the ellipsis. */
const TITLE_BUDGET = 40;

function shorten(title: string): string {
  const characters = Array.from(title);
  if (characters.length <= TITLE_BUDGET) return title;
  return `${characters
    .slice(0, TITLE_BUDGET - 1)
    .join("")
    .trimEnd()}…`;
}

type ThreadsById = ReadonlyMap<string, PluginSidebarThread>;

/**
 * The way back out of a child thread.
 *
 * The list draws a child inside its parent's row rather than as a row of its
 * own, so the child's page says nothing about where it hangs. This header
 * button names the parent and opens it; bb folds it into the thread menu when
 * the header is narrow. The parent may be archived or in another project.
 */
export const parentHeaderAction: PluginThreadActionRegistration<ThreadsById> = {
  id: "parent",
  title: "Parent thread",
  icon: PARENT_ICON,
  group: THREAD_ACTION_GROUPS.open,
  placement: "header",
  useData() {
    const { threads } = useSidebarThreads();
    return useMemo(() => new Map(threads.map((thread) => [thread.id, thread])), [threads]);
  },
  item({ thread, data, navigate }) {
    const parent = thread.parentThreadId ? data.get(thread.parentThreadId) : undefined;
    if (!parent) return null;
    const title = threadDisplayTitle(parent);
    return {
      label: `Parent: ${shorten(title)}`,
      detail: title,
      icon: PARENT_ICON,
      run: () => navigate.toThread(parent.id),
    };
  },
};
