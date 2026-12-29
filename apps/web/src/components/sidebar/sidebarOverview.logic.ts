import { threadGroups } from "@t3tools/client-runtime/state/thread-groups";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { isSubagentShellActive } from "@t3tools/client-runtime/state/thread-subagents";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell, ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

import type { SidebarThreadSummary } from "../../types";

const NEEDS_YOU = new Set(["approval", "input", "action", "request", "failed", "limited"]);

export function threadNeedsYou(thread: SidebarThreadSummary): boolean {
  return NEEDS_YOU.has(resolveThreadListRowStatus(thread));
}

export type OverviewGroup = "needs-you" | "in-progress";

/** Where a thread lists above the topics. Null when nothing about it is current. */
export function overviewGroup(
  thread: SidebarThreadSummary,
  working: boolean,
  /** The open thread, which was in progress when it was opened or since. */
  held: boolean,
): OverviewGroup | null {
  if (threadNeedsYou(thread)) return "needs-you";
  // A finished thread keeps its place until the user has opened it.
  return working || held || hasUnseenCompletion(thread) ? "in-progress" : null;
}

export function isOpenThread(thread: SidebarThreadSummary, now: string): boolean {
  return thread.settledOverride !== "settled" && !effectiveSnoozed(thread, { now });
}

/** The time a topic row shows. */
const lastActive = (thread: SidebarThreadSummary) =>
  Date.parse(resolveThreadActivityTimestamp(thread) ?? "") || 0;

/** Lists each topic's threads latest first, below its pinned ones. Topics keep their places. */
export function latestFirstInTopics(
  threads: readonly SidebarThreadSummary[],
): readonly SidebarThreadSummary[] {
  const topics = new Map(
    [...threadGroups(threads)].map(([id, members]) => [
      id,
      members
        .toSorted((left, right) => {
          const pinned = Number(right.pinnedAt != null) - Number(left.pinnedAt != null);
          return pinned || (left.pinnedAt != null ? 0 : lastActive(right) - lastActive(left));
        })
        .values(),
    ]),
  );
  return threads.map((thread) =>
    thread.group ? (topics.get(thread.group.id)?.next().value ?? thread) : thread,
  );
}

const RECENT_TOPIC_THREADS = 4;

/**
 * The threads a long topic folds away: all but the pinned, the most recent and the open one.
 * Empty when that would hide a single thread, whose row takes no more room than the button.
 */
export function foldedTopicThreads(
  members: readonly SidebarThreadSummary[],
  openThreadId: string | null,
): ReadonlySet<SidebarThreadSummary> {
  const folded = members
    .filter((thread) => thread.pinnedAt == null)
    .toSorted((left, right) => lastActive(right) - lastActive(left))
    .slice(RECENT_TOPIC_THREADS)
    .filter((thread) => thread.id !== openThreadId);
  return new Set(folded.length > 1 ? folded : []);
}

const PROJECT_TOPIC_PREFIX = "project:";

/** A topic drawn for a project's ungrouped threads. No thread stores it. */
export const isProjectTopic = (groupId: string) => groupId.startsWith(PROJECT_TOPIC_PREFIX);

interface TopicThread {
  readonly topicId: string;
  readonly thread: SidebarThreadSummary;
}
// Rows are memoized on the thread object, so an unchanged thread keeps its copy.
const topicThreads = new WeakMap<SidebarThreadSummary, TopicThread>();
const sourceThreads = new WeakMap<SidebarThreadSummary, SidebarThreadSummary>();

/**
 * Lists each open ungrouped thread under its project: in the group that has the project's name
 * when there is one, else in a topic of its own.
 */
export function withProjectTopics(
  threads: readonly SidebarThreadSummary[],
  projectNameOf: (thread: SidebarThreadSummary) => string | null,
): readonly SidebarThreadSummary[] {
  const now = new Date().toISOString();
  const groupByName = new Map<string, ThreadGroup>();
  for (const { group } of threads) {
    if (group && !groupByName.has(group.name.toLowerCase()))
      groupByName.set(group.name.toLowerCase(), group);
  }
  return threads.map((thread) => {
    if (thread.group || !isOpenThread(thread, now)) return thread;
    const name = projectNameOf(thread);
    if (name === null) return thread;
    const group = groupByName.get(name.toLowerCase()) ?? {
      id: `${PROJECT_TOPIC_PREFIX}${name.toLowerCase()}`,
      name,
    };
    const cached = topicThreads.get(thread);
    if (cached?.topicId === group.id) return cached.thread;
    const listed = { ...thread, group };
    topicThreads.set(thread, { topicId: group.id, thread: listed });
    sourceThreads.set(listed, thread);
    return listed;
  });
}

/** The thread as stored: in its own group, not the topic it lists under. */
export const storedThread = (thread: SidebarThreadSummary) => sourceThreads.get(thread) ?? thread;

export const storedThreadGroup = (thread: SidebarThreadSummary): ThreadGroup | null =>
  storedThread(thread).group ?? null;

const millis = (at: DateTime.Utc | null | undefined) => (at ? DateTime.toEpochMillis(at) : 0);

const SAME_BATCH_MS = 60_000;

/**
 * The helpers a thread is running, and the ones that finished beside them. Helpers from earlier
 * work ended before the oldest running one began, so they stay out.
 */
export function currentHelpers(
  threadId: ThreadId,
  descendants: ReadonlyArray<OrchestrationV2ThreadShell>,
) {
  const children = descendants.filter(
    (shell) => shell.lineage.parentThreadId === threadId && shell.archivedAt === null,
  );
  const active = children.filter(isSubagentShellActive);
  if (active.length === 0) return { active, finished: [] };
  const since = Math.min(
    ...active.map((shell) => millis(shell.activityRunStartedAt ?? shell.createdAt)),
  );
  const finished = children.filter(
    (shell) =>
      !isSubagentShellActive(shell) &&
      // A helper the provider runs itself records no end, so its start decides.
      (shell.latestRunCompletedAt
        ? millis(shell.latestRunCompletedAt) >= since
        : millis(shell.createdAt) >= since - SAME_BATCH_MS),
  );
  return { active, finished };
}
