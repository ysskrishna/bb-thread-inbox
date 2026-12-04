// Thread-log events that fail a scratch seed. Agent output (item/*) means the
// fixture ran a provider turn, and other provider events are errors. Two
// provider events are not: warnings, and notifications BB does not map
// (provider/unhandled), which newer Codex CLIs add over time. turn/* is allowed:
// the empty initial turn starts before the seed stops it (stopFirstTurn).
// An unmapped notification that reports agent activity (item/* or output
// deltas) still fails.
const TOLERATED_PROVIDER_EVENTS = new Set(["provider/warning", "provider/unhandled"]);
const agentActivity = (rawType = "") => rawType.startsWith("item/") || rawType.endsWith("/outputDelta");

export function unexpectedSeedEvents(events) {
  return events.filter(({ type, data }) => {
    if (type.startsWith("item/")) return true;
    if (type === "provider/unhandled" && agentActivity(data?.rawType)) return true;
    return type.startsWith("provider/") && !TOLERATED_PROVIDER_EVENTS.has(type);
  });
}

// Stops an idle fixture once its first turn has started. A stop that arrives
// while the host is still provisioning the thread cancels provisioning but can
// leave the pending turn to start afterwards; the fixture then looks idle to
// the seed checks, starts a provider turn moments later, and stays working.
// Waiting for turn/started and stopping in-process keeps the gap to a few ms,
// normally before the provider makes its first request; if it ever gets one
// out, its error event still fails the seed checks.
export async function stopFirstTurn(url, threadId, { waitMs = 30_000 } = {}) {
  const thread = `${url}/api/v1/threads/${encodeURIComponent(threadId)}`;
  const started = await fetch(`${thread}/events/wait?type=turn%2Fstarted&waitMs=${waitMs}`, {
    signal: AbortSignal.timeout(waitMs + 10_000),
  });
  await started.body?.cancel();
  if (started.status !== 200) {
    throw new Error(`Fixture ${threadId} did not start its first turn within ${waitMs} ms (HTTP ${started.status})`);
  }
  const stopped = await fetch(`${thread}/stop`, { method: "POST", signal: AbortSignal.timeout(30_000) });
  await stopped.body?.cancel();
  if (!stopped.ok) throw new Error(`Cannot stop fixture ${threadId} (HTTP ${stopped.status})`);
}
