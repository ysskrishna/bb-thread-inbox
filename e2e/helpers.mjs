import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { test as base, expect } from "@playwright/test";

if (!process.env.E2E_FIXTURE) throw new Error("Use npm run e2e so the scratch launcher owns the server");
export const fixture = JSON.parse(readFileSync(process.env.E2E_FIXTURE, "utf8"));
if (new URL(fixture.url).port === "38886" || !fixture.env.BB_DATA_DIR.startsWith("/tmp/bb-thread-inbox-smoke-")) {
  throw new Error("E2E fixture must target a scratch server");
}

for (const key of [
  "HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "TMPDIR",
]) {
  if (!fixture.env[key]?.startsWith(`${fixture.env.BB_DATA_DIR}/`))
    throw new Error(`CLI ${key} must be inside scratch`);
}

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /\[plugin:bb-thread-inbox\]|is not a function|ReferenceError|TypeError/.test(message.text())
      ) {
        errors.push(message.text());
      }
    });
    await use(page);
    expect(errors, "sidebar/browser JavaScript errors").toEqual([]);
  },
});

export async function cli(args) {
  const { stdout } = await promisify(execFile)(fixture.bb, [...args, "--json"], {
    env: fixture.env,
    timeout: 30_000,
  });
  return JSON.parse(stdout);
}

export async function rpc(request, method, input = {}) {
  const response = await request.post(`${fixture.url}/api/v1/plugins/bb-thread-inbox/rpc/${method}`, { data: input });
  expect(response.ok(), `RPC ${method}: ${await response.text()}`).toBe(true);
  const payload = await response.json();
  expect(payload.ok, `RPC ${method} failed`).toBe(true);
  return payload.result;
}

export function shelf(page, name) {
  return page.getByRole("region", { name, exact: true });
}

export function link(page, title, name = "Active") {
  return shelf(page, name).getByRole("link", { name: new RegExp(`${title}$`) });
}

export async function menu(page, title, name = "Active") {
  await link(page, title, name).click({ button: "right" });
  return page.getByRole("menu", { name: "Thread actions", exact: true });
}

export async function expand(page, name) {
  const header = shelf(page, name).getByRole("button", { name: new RegExp(`^${name}`) });
  if ((await header.getAttribute("aria-expanded")) === "false") await header.click();
}

export async function reset(request) {
  await rpc(request, "updateSidebarSettings", fixture.defaultSettings);
  for (const thread of fixture.threads) {
    await cli(["thread", "unpin", thread.id]);
    await cli(["thread", "read", thread.id]);
    await rpc(request, "unsnooze", { threadId: thread.id });
    await rpc(request, "unsettle", { threadId: thread.id });
  }
  await rpc(request, "reorderInbox", { inboxThreadIds: fixture.threads.map(({ id }) => id) });
}

// Host chrome between bb.sidebar.width and the space the host gives plugin
// content: the nav rail, a border and, where scrollbars are not overlays
// (Linux), the sidebar's stable scrollbar gutter. It differs by host version
// and platform, so open() measures the host's sidebar content box (not the
// plugin, so the specs' plugin width checks stay meaningful) and sizes the
// sidebar to give it the requested width. The measured offset is reused.
let sidebarChrome = 60;

// Content box of the host scroll container that holds the plugin root.
function hostContentWidth(page) {
  return page.locator("[data-bb-thread-inbox-root]").evaluate((root) => {
    for (let node = root.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/auto|scroll/.test(style.overflowY)) {
        return node.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
      }
    }
    throw new Error("No host scroll container around the plugin root");
  });
}

async function ready(page, empty) {
  if (empty) {
    await expect(page.getByText("All clear. Time to touch some grass.")).toBeVisible();
  } else {
    await expect(shelf(page, "Active")).toBeVisible();
  }
}

export async function open(page, { theme = "light", width = 320, empty = false, core = false } = {}) {
  await page.addInitScript(
    ({ theme, width, core, chrome }) => {
      localStorage.setItem("bb.theme", theme);
      // Historical drag/grouping flows explicitly exercise saved manual order.
      // Core acceptance leaves preferences absent to exercise shipped defaults.
      if (!core) {
        localStorage.getItem("bb-thread-inbox:active-sort:v1") ??
          localStorage.setItem("bb-thread-inbox:active-sort:v1", "manual");
        localStorage.getItem("bb-thread-inbox:shelf-expansion:v1") ??
          localStorage.setItem("bb-thread-inbox:shelf-expansion:v1", JSON.stringify({ working: true }));
      }
      localStorage.setItem("bb.sidebar.width", String(width + chrome));
    },
    { theme, width, core, chrome: sidebarChrome },
  );
  await page.goto(fixture.url);
  await ready(page, empty);
  const content = await hostContentWidth(page);
  if (content === width) return;
  // The host keeps the width per tab in sessionStorage, which wins over
  // localStorage on reload, so correct the tab's value.
  sidebarChrome += width - content;
  await page.evaluate((value) => sessionStorage.setItem("bb.sidebar.width", value), String(width + sidebarChrome));
  await page.reload();
  await ready(page, empty);
  expect(await hostContentWidth(page), "host sidebar content width after correction").toBe(width);
}
