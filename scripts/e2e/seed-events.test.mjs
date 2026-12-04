import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { stopFirstTurn, unexpectedSeedEvents } from "./seed-events.mjs";

const types = (events) => unexpectedSeedEvents(events).map((event) => event.type);

test("seed events tolerate provider warnings and any unhandled provider notification", () => {
  assert.deepEqual(
    types([
      { type: "provider/warning", data: {} },
      { type: "provider/unhandled", data: { rawType: "account/updated" } },
      { type: "provider/unhandled", data: { rawType: "some/new-notification" } },
      { type: "turn/started", data: {} },
      { type: "thread/status", data: {} },
    ]),
    [],
  );
});

test("seed events reject agent output and provider errors", () => {
  assert.deepEqual(
    types([
      { type: "item/completed", data: {} },
      { type: "provider/error", data: {} },
      { type: "provider/warning", data: {} },
    ]),
    ["item/completed", "provider/error"],
  );
});

test("seed events reject unmapped notifications that report agent activity", () => {
  assert.deepEqual(
    types([
      { type: "provider/unhandled", data: { rawType: "item/reasoning/summaryPartAdded" } },
      { type: "provider/unhandled", data: { rawType: "command/exec/outputDelta" } },
      { type: "provider/unhandled", data: {} },
    ]),
    ["provider/unhandled", "provider/unhandled"],
  );
});

async function stubHost(waitStatus) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.statusCode = request.url.includes("/events/wait") ? waitStatus : 200;
    response.end(response.statusCode === 204 ? undefined : "{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}

test("idle fixtures are stopped only after their first turn starts", async () => {
  const host = await stubHost(200);
  try {
    await stopFirstTurn(host.url, "thr_a", { waitMs: 50 });
    assert.deepEqual(host.requests, [
      "GET /api/v1/threads/thr_a/events/wait?type=turn%2Fstarted&waitMs=50",
      "POST /api/v1/threads/thr_a/stop",
    ]);
  } finally {
    await host.close();
  }
});

test("idle fixtures fail without stopping when no turn starts", async () => {
  const host = await stubHost(204);
  try {
    await assert.rejects(stopFirstTurn(host.url, "thr_b", { waitMs: 50 }), /did not start its first turn/);
    assert.equal(host.requests.length, 1);
  } finally {
    await host.close();
  }
});
