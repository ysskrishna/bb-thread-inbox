import { canPark, rowParkSignals, type ThreadRowWork } from "./lifecycle";

export const MINUTES_PER_DAY = 24 * 60;
/** The policy sweep runs every five minutes, so a shorter wait settles no sooner. */
export const MIN_AUTO_SETTLE_AFTER_MINUTES = 5;
export const MAX_AUTO_SETTLE_AFTER_MINUTES = 90 * MINUTES_PER_DAY;
/** 30 minutes, 1 hour, 6 hours, 1 day and 7 days. */
export const AUTO_SETTLE_PRESET_MINUTES = [30, 60, 6 * 60, MINUTES_PER_DAY, 7 * MINUTES_PER_DAY] as const;
const MINUTE_MS = 60 * 1_000;

export type SettledOverride = "active" | "settled";

export interface AutoSettleLifecycleState {
  parkedAt?: number | null;
  settledAt: number | null;
  settledOverride: SettledOverride | null;
  snoozedUntil: number | null;
}

/** The fields of a bb project-thread row that the policy reads. */
export interface AutoSettleThread extends ThreadRowWork {
  createdAt: number;
  latestAttentionAt: number;
  pinnedAt: number | null;
  updatedAt: number;
}

export type AutoSettlePullRequest =
  | { outcome: "absent" }
  | { outcome: "unknown" }
  | {
      outcome: "available";
      state: "closed" | "draft" | "merged" | "open";
      updatedAt: string;
    };

interface AutoSettleSettings {
  afterMinutes: number | null;
  onMerge: boolean;
  keepPullRequests?: boolean;
}

type AutoSettleDecision = "keep" | "settle" | "unsettle";

// Live work, questions and pins stay visible until the user resolves them.
function cannotAutoSettle(lifecycle: AutoSettleLifecycleState | null, thread: AutoSettleThread): boolean {
  return (
    thread.pinnedAt !== null ||
    !canPark(rowParkSignals(thread)) ||
    lifecycle?.parkedAt != null ||
    lifecycle?.snoozedUntil != null
  );
}

/** Whether deciding this thread's policy state requires a PR lookup. */
export function autoSettleNeedsPullRequest(
  lifecycle: AutoSettleLifecycleState | null,
  thread: AutoSettleThread,
): boolean {
  return !isAutoSettled(lifecycle) && lifecycle?.settledOverride == null && !cannotAutoSettle(lifecycle, thread);
}

/** Settled by the policy itself, not by the user. */
export function isAutoSettled(lifecycle: AutoSettleLifecycleState | null): boolean {
  return lifecycle?.settledAt != null && lifecycle.settledOverride == null;
}

/**
 * An ordinary pass leaves a thread the policy settled alone. Only the checks
 * that need no PR lookup can return it to Active: anything that would keep a
 * live thread out of policy reach, such as a pin or running work.
 */
export function decideAutoSettledThread(
  lifecycle: AutoSettleLifecycleState | null,
  thread: AutoSettleThread,
): AutoSettleDecision {
  return cannotAutoSettle(lifecycle, thread) ||
    (lifecycle?.settledAt != null && thread.latestAttentionAt > lifecycle.settledAt)
    ? "unsettle"
    : "keep";
}

export function isValidAutoSettleAfterMinutes(minutes: number): boolean {
  return (
    Number.isInteger(minutes) && minutes >= MIN_AUTO_SETTLE_AFTER_MINUTES && minutes <= MAX_AUTO_SETTLE_AFTER_MINUTES
  );
}

/** Invalid settings disable inactivity settling instead of hiding work. */
export function parseAutoSettleAfterMinutes(enabled: boolean, rawMinutes: string): number | null {
  if (!enabled) return null;
  const minutes = Number(rawMinutes);
  return isValidAutoSettleAfterMinutes(minutes) ? minutes : null;
}

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;

/** A whole number of minutes in words, such as "1 hour 30 minutes" or "3 days". */
export function formatAutoSettleDuration(minutes: number): string {
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / 60);
  const rest = minutes % 60;
  const parts = [
    days ? plural(days, "day") : "",
    hours ? plural(hours, "hour") : "",
    rest || minutes === 0 ? plural(rest, "minute") : "",
  ];
  return parts.filter(Boolean).join(" ");
}

/**
 * Resolve one automatic transition. Explicit user overrides are immutable
 * here; real thread activity clears them through the lifecycle event handler.
 */
export function decideAutoSettle({
  lifecycle,
  now,
  pullRequest,
  settings,
  thread,
}: {
  lifecycle: AutoSettleLifecycleState | null;
  now: number;
  pullRequest: AutoSettlePullRequest;
  settings: AutoSettleSettings;
  thread: AutoSettleThread;
}): AutoSettleDecision {
  if (lifecycle?.settledOverride != null) return "keep";

  if (isAutoSettled(lifecycle)) return decideAutoSettledThread(lifecycle, thread);
  if (cannotAutoSettle(lifecycle, thread)) return "keep";

  // A failed lookup is not evidence that no open PR exists. Keep the current
  // state until the next evaluation can make a safe decision.
  if (pullRequest.outcome === "unknown") return "keep";

  const activityAt = Math.max(thread.createdAt, thread.updatedAt, thread.latestAttentionAt);
  let shouldSettle = false;

  if (pullRequest.outcome === "available") {
    const terminal = pullRequest.state === "closed" || (settings.onMerge && pullRequest.state === "merged");
    if (terminal) {
      const pullRequestUpdatedAt = Date.parse(pullRequest.updatedAt);
      // A malformed terminal timestamp is not evidence that the PR finished
      // after the thread's last activity. Keep the current state until a
      // trustworthy response arrives rather than hiding active work.
      if (Number.isNaN(pullRequestUpdatedAt)) return "keep";
      shouldSettle = pullRequestUpdatedAt >= activityAt;
    }
  }

  if (!shouldSettle && settings.afterMinutes !== null) {
    const keepPullRequest = settings.keepPullRequests === true && pullRequest.outcome === "available";
    shouldSettle = !keepPullRequest && activityAt < now - settings.afterMinutes * MINUTE_MS;
  }

  return shouldSettle ? "settle" : "keep";
}
