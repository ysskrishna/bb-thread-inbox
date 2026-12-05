// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { useBbNavigate, useSdk, type PluginThreadActionTarget } from "@get-bb/plugin-sdk/app";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk";
import { renderSlot } from "./test-slot";
import { sidebarThread as thread } from "./test-fixtures";
import { PARENT_ICON } from "./parent-header-action";

// Load through the harness so the plugin's `@get-bb/plugin-sdk/app` import binds
// to the test runtime.
const app = await loadPluginApp(() => import("../app"));
const parentAction = app.threadActions.find((action) => action.id === "parent")!;

function target(sidebar: PluginSidebarThread): PluginThreadActionTarget {
  return { ...sidebar, archivedAt: null, pinnedAt: null, sectionId: null, isHidden: false } as never;
}

/** Stands in for bb's header: one `useData` call, then `item` for the open thread. */
function render(threads: PluginSidebarThread[], openThreadId: string) {
  const open = threads.find((candidate) => candidate.id === openThreadId)!;
  function Header() {
    const data = parentAction.useData!({ threadIds: [open.id], experimental_threads: [target(open)] });
    const sdk = useSdk();
    const navigate = useBbNavigate();
    const action = parentAction.item({ thread: target(open), data, sdk, navigate } as never);
    if (!action) return null;
    return (
      <button
        type="button"
        title={action.detail}
        data-icon-name={action.icon}
        onClick={() => void action.run({} as never)}
      >
        {action.label}
      </button>
    );
  }
  return renderSlot(
    { component: Header },
    {},
    {
      sidebarThreads: {
        status: "ready",
        threads,
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
    },
  );
}

afterEach(cleanup);

describe("parent header action", () => {
  // One path on every host: the header thread action, never the retired slot too.
  it("registers once, as a header thread action with its own arrow icon", () => {
    expect(app.threadHeaderActions).toEqual([]);
    expect(app.threadActions.filter((action) => action.id === "parent")).toHaveLength(1);
    expect(parentAction).toMatchObject({ placement: "header", icon: PARENT_ICON, title: "Parent thread" });
    expect(app.icons.map((icon) => icon.name)).toEqual([PARENT_ICON]);
  });

  it("names the parent and opens it on click", () => {
    const rendered = render(
      [thread({ id: "parent", title: "Fix flaky checkout tests" }), thread({ id: "child", parentThreadId: "parent" })],
      "child",
    );
    const button = screen.getByRole("button", { name: "Parent: Fix flaky checkout tests" });
    expect(button.title).toBe("Fix flaky checkout tests");
    expect(button.dataset.iconName).toBe(PARENT_ICON);
    fireEvent.click(button);
    expect(rendered.navigateCalls).toEqual([{ method: "toThread", threadId: "parent", options: undefined }]);
  });

  it("truncates a long title and keeps it whole in the tooltip", () => {
    const title = "Migrate the legacy payments service to the new billing pipeline";
    render([thread({ id: "parent", title }), thread({ id: "child", parentThreadId: "parent" })], "child");
    const button = screen.getByRole("button");
    expect(button.textContent).toBe("Parent: Migrate the legacy payments service to…");
    expect(button.title).toBe(title);
  });

  it("shows nothing on a root thread or when the parent is gone", () => {
    render([thread({ id: "root" }), thread({ id: "orphan", parentThreadId: "deleted" })], "root");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    render([thread({ id: "root" }), thread({ id: "orphan", parentThreadId: "deleted" })], "orphan");
    expect(screen.queryByRole("button")).toBeNull();
  });

  // An archived parent is out of the list but still the way back.
  it("names an archived parent", () => {
    render(
      [
        thread({ id: "parent", title: "Archived parent", isArchived: true }),
        thread({ id: "child", parentThreadId: "parent" }),
      ],
      "child",
    );
    expect(screen.getByRole("button").textContent).toBe("Parent: Archived parent");
  });
});
