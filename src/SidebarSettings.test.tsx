// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { SidebarSettings } from "./SidebarSettings";
import { DEFAULT_SIDEBAR_SETTINGS, type SidebarSettingsValues } from "./sidebar-settings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});
const extraRpc = {
  listProjects: () => ({ projects: [] }),
  listProjectIconSettings: () => ({ projects: [] }),
  getProjectColors: () => ({ colors: {} }),
};

it.each([false, true])("drains an edit made during a pending save, unmounted=%s", async (unmount) => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false, dockShelves: false };
  const pending = deferred<void>();
  const writes: Partial<SidebarSettingsValues>[] = [];
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: async (input) => {
          writes.push(input as Partial<SidebarSettingsValues>);
          if (writes.length === 1) await pending.promise;
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  await openAdvancedSettings();
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("switch", { name: "Dock shelves to the bottom" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(writes).toEqual([{ dockShelves: true }]);
  fireEvent.click(screen.getByRole("switch", { name: "Working shelf" }));
  if (unmount) slot.lifecycle.unmount();
  await act(async () => {
    pending.resolve();
  });
  if (!unmount) {
    expect(writes).toEqual([{ dockShelves: true }]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
  }
  expect(writes).toEqual([{ dockShelves: true }, { workingShelf: true }]);
  expect(stored).toMatchObject({ dockShelves: true, workingShelf: true });
});

it("saves a reversal of the same field made while its first write is pending", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false };
  const pending = deferred<void>();
  const writes: unknown[] = [];
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: async (input) => {
          writes.push(input);
          if (writes.length === 1) await pending.promise;
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const toggle = await openAdvancedSettings();
  vi.useFakeTimers();
  fireEvent.click(toggle);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  fireEvent.click(toggle);
  slot.lifecycle.unmount();
  await act(async () => {
    pending.resolve();
  });
  expect(writes).toEqual([{ workingShelf: true }, { workingShelf: false }]);
  expect(stored.workingShelf).toBe(false);
});

it.each([false, true])("preserves an unrelated remote edit, realtime delivered=%s", async (realtime) => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false };
  const writes: unknown[] = [];
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          writes.push(input);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const toggle = await openAdvancedSettings();
  vi.useFakeTimers();
  fireEvent.click(toggle);
  stored = { ...stored, childSortDirection: "descending" };
  if (realtime) await slot.behavior.emitRealtime("sidebar-settings", {});
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(writes).toEqual([{ workingShelf: true }]);
  expect(stored).toMatchObject({ workingShelf: true, childSortDirection: "descending" });
  expect(screen.getByLabelText("Child threads sort direction")).toHaveProperty("value", "descending");
});

it("flushes a valid edit when leaving before the debounce expires", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false };
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  fireEvent.click(await openAdvancedSettings());
  slot.lifecycle.unmount();
  await waitFor(() => expect(stored.workingShelf).toBe(true));
});

it("removes obsolete archive-preview cache keys before an early save", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false };
  localStorage.setItem("bb-thread-inbox:settings-cache:v1", JSON.stringify({ ...stored, archivedShelfEnabled: true }));
  const pending = deferred<SidebarSettingsValues>();
  const writes: unknown[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => pending.promise,
        updateSidebarSettings: (input) => {
          expect(input).not.toHaveProperty("archivedShelfEnabled");
          writes.push(input);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  fireEvent.click(await openAdvancedSettings());
  await waitFor(() => expect(writes).toEqual([{ workingShelf: true }]));
  await act(async () => {
    pending.resolve(DEFAULT_SIDEBAR_SETTINGS);
  });
  expect(screen.getByRole("switch", { name: "Working shelf" }).getAttribute("aria-checked")).toBe("true");
  expect(JSON.parse(localStorage.getItem("bb-thread-inbox:settings-cache:v1")!)).not.toHaveProperty(
    "archivedShelfEnabled",
  );
});

it("keeps the typing debounce when an earlier settings save finishes", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false };
  const pending = deferred<void>();
  const writes: unknown[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: async (input) => {
          writes.push(input);
          if (writes.length === 1) await pending.promise;
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const toggle = await openAdvancedSettings();
  vi.useFakeTimers();
  fireEvent.click(toggle);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  chooseSettleWait("Custom...");
  const minutes = screen.getByRole("spinbutton", { name: "Custom minutes before auto-settle" });
  fireEvent.change(minutes, { target: { value: "90" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
    pending.resolve();
  });
  expect(writes).toEqual([{ workingShelf: true }]);
  fireEvent.change(minutes, { target: { value: "120" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(499);
  });
  expect(writes).toHaveLength(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(writes).toEqual([{ workingShelf: true }, { autoSettleAfterMinutes: 120 }]);
});

it("replaces the compact switch with a thread display choice", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, workingShelf: false };
  const writes: Partial<SidebarSettingsValues>[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          writes.push(input as Partial<SidebarSettingsValues>);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const picker = await screen.findByRole("combobox", { name: "Thread display" });
  const projectIconOnly = screen.getByRole("switch", { name: "Hide project names in compact cards" });
  expect(projectIconOnly.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("switch", { name: "Compact working threads" })).toBeNull();
  expect([...(picker as HTMLSelectElement).options].map((option) => option.textContent)).toEqual([
    "Full cards",
    "Compact working threads",
    "Compact all threads",
  ]);
  expect((picker as HTMLSelectElement).value).toBe("full");
  fireEvent.change(picker, { target: { value: "compact-working" } });
  await waitFor(() => expect(writes).toEqual([{ threadDisplay: "compact-working" }]));
  // The Compact all options appear only with that choice.
  expect(screen.queryByRole("switch", { name: "Keep pinned threads full" })).toBeNull();
  fireEvent.change(picker, { target: { value: "compact-all" } });
  fireEvent.click(await screen.findByRole("switch", { name: "Keep pinned threads full" }));
  fireEvent.click(screen.getByRole("switch", { name: "Keep woken threads full" }));
  fireEvent.click(projectIconOnly);
  await waitFor(() =>
    expect(stored).toMatchObject({
      threadDisplay: "compact-all",
      compactProjectIconOnly: true,
      keepPinnedThreadsFull: true,
      keepWokeThreadsFull: true,
    }),
  );
});

const RANGE_ERROR = "Enter 5 to 129600 minutes (90 days)";

function renderSettings(initial: Partial<SidebarSettingsValues> = {}) {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, ...initial };
  const writes: Partial<SidebarSettingsValues>[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          writes.push(input as Partial<SidebarSettingsValues>);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  return writes;
}

function chooseSettleWait(option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Settle after" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

it.each([
  [4320, "Custom"],
  [1440, "1 day"],
  [129_600, "Custom"],
])("shows a stored %i-minute settle wait as %s", async (autoSettleAfterMinutes, label) => {
  renderSettings({ autoSettleAfterMinutes });
  expect((await screen.findByRole("combobox", { name: "Settle after" })).textContent).toBe(label);
  const custom = screen.queryByRole("spinbutton", { name: "Custom minutes before auto-settle" });
  expect(custom ? Number((custom as HTMLInputElement).value) : null).toBe(
    label === "Custom" ? autoSettleAfterMinutes : null,
  );
});

it("saves a preset settle wait and offers 30 minutes to 7 days", async () => {
  const writes = renderSettings();
  const select = await screen.findByRole("combobox", { name: "Settle after" });
  expect(select.textContent).toBe("7 days");
  fireEvent.keyDown(select, { key: "Enter" });
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "30 minutes",
    "1 hour",
    "6 hours",
    "1 day",
    "7 days",
    "Custom...",
  ]);
  fireEvent.click(screen.getByRole("option", { name: "30 minutes" }));
  await waitFor(() => expect(writes).toEqual([{ autoSettleAfterMinutes: 30 }]));
  expect(screen.queryByRole("spinbutton", { name: "Custom minutes before auto-settle" })).toBeNull();
});

it.each(["0", "4", "-5", "1.5", "129601", ""])("rejects a custom settle wait of %j without saving", async (value) => {
  const writes = renderSettings({ autoSettleAfterMinutes: 4320 });
  const minutes = await screen.findByRole("spinbutton", { name: "Custom minutes before auto-settle" });
  fireEvent.change(minutes, { target: { value } });
  expect(screen.getByRole("alert").textContent).toBe(RANGE_ERROR);
  expect(minutes.getAttribute("aria-invalid")).toBe("true");
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(writes).toEqual([]);
});

it.each([
  ["5", 5, "= 5 minutes"],
  ["90", 90, "= 1 hour 30 minutes"],
  ["129600", 129_600, "= 90 days"],
])("accepts a custom settle wait of %s minutes", async (value, saved, readable) => {
  const writes = renderSettings();
  await screen.findByRole("combobox", { name: "Settle after" });
  chooseSettleWait("Custom...");
  const minutes = screen.getByRole("spinbutton", { name: "Custom minutes before auto-settle" });
  fireEvent.change(minutes, { target: { value } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(minutes.getAttribute("aria-invalid")).toBe("false");
  expect(screen.getByText(readable.slice(2)).parentElement!.textContent).toBe(readable);
  expect(screen.getByText(RANGE_ERROR)).toBeTruthy();
  await waitFor(() => expect(writes).toEqual([{ autoSettleAfterMinutes: saved }]));
});

async function openAdvancedSettings() {
  const summary = await screen.findByText("Advanced settings");
  const details = summary.closest("details")!;
  if (!details.open) fireEvent.click(summary);
  return screen.getByRole("switch", { name: "Working shelf" });
}
