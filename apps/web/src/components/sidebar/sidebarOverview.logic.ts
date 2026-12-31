import { pinOrderKeyBetween } from "@t3tools/client-runtime/state/thread-sort";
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
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import * as DateTime from "effect/DateTime";

import type { SidebarThreadSummary } from "../../types";

const ASKS = new Set(["approval", "input", "action", "request", "failed", "limited"]);

/** What an open pull request waits for. "open" waits for nothing the user can do yet. */
export type PullRequestNeed = "conflict" | "checks" | "merge" | "open";

const PULL_REQUEST_NEEDS: readonly PullRequestNeed[] = ["conflict", "checks", "merge", "open"];

function linkNeed({ snapshot, watch }: ThreadPullRequestLink): PullRequestNeed {
  // The agent acts on a pull request it watches.
  if (!snapshot || snapshot.isDraft || watch) return "open";
  if (snapshot.mergeability === "conflicting") return "conflict";
  if (snapshot.checksState === "failing") return "checks";
  return snapshot.mergeability === "mergeable" &&
    snapshot.checksState !== "pending" &&
    snapshot.reviewDecision !== "changes-requested" &&
    snapshot.reviewDecision !== "review-required"
    ? "merge"
    : "open";
}

/** The thread's open pull request with the most pressing need, or null when none is open. */
export function pressingPullRequest(
  thread: SidebarThreadSummary,
): { readonly link: ThreadPullRequestLink; readonly need: PullRequestNeed } | null {
  const [pressing] = (thread.pullRequests ?? [])
    .filter((link) => link.source !== "stack-dismissed" && link.snapshot?.state === "open")
    .map((link) => ({ link, need: linkNeed(link) }))
    .toSorted(
      (left, right) =>
        PULL_REQUEST_NEEDS.indexOf(left.need) - PULL_REQUEST_NEEDS.indexOf(right.need),
    );
  if (!pressing) return null;
  // Until the agent stops, the pull request is still its work.
  return resolveThreadListRowStatus(thread) === "ready" ? pressing : { ...pressing, need: "open" };
}

export function threadPullRequestNeed(thread: SidebarThreadSummary): PullRequestNeed | null {
  return pressingPullRequest(thread)?.need ?? null;
}

export function threadNeedsYou(thread: SidebarThreadSummary): boolean {
  if (ASKS.has(resolveThreadListRowStatus(thread))) return true;
  const need = threadPullRequestNeed(thread);
  return need !== null && need !== "open";
}

const RECENT_THREADS = 4;

/** The shortcuts above the topics: what needs the user, what runs, and what ran last. */
export function overviewShortcuts<T extends SidebarThreadSummary>(
  threads: readonly T[],
  isWorking: (thread: T) => boolean,
  /** The open thread, which had a shortcut when it was opened or since. */
  isHeld: (thread: T) => boolean,
) {
  const needsYou: T[] = [];
  const live: T[] = [];
  const rest: T[] = [];
  for (const thread of threads)
    (threadNeedsYou(thread) ? needsYou : isWorking(thread) ? live : rest).push(thread);
  rest.sort((left, right) => lastActive(right) - lastActive(left));
  // A finished thread keeps its place until the user has opened it.
  const kept = new Set(rest.filter((thread) => isHeld(thread) || hasUnseenCompletion(thread)));
  for (const thread of rest) if (kept.size < RECENT_THREADS) kept.add(thread);
  return { needsYou, live, recent: rest.filter((thread) => kept.has(thread)) };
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

/**
 * The key writes that move a thread to another topic and keep both topics in place. A topic lists
 * where its lowest key sorts, so the thread goes right above the new topic's lowest key, and the
 * next holder in the old topic takes the thread's key. Null when a key is missing or not writable.
 */
export function topicMoveKeys(input: {
  readonly id: string;
  readonly from: readonly string[];
  readonly to: readonly string[];
  readonly placeKeys: ReadonlyMap<string, string | null>;
  readonly writable: ReadonlySet<string>;
}): ReadonlyArray<{ readonly id: string; readonly orderKey: string }> | null {
  const { id, placeKeys, writable } = input;
  const holder = (ids: readonly string[]) =>
    ids
      .flatMap((member) => {
        const key = placeKeys.get(member);
        return key == null || member === id ? [] : [{ id: member, key }];
      })
      .toSorted((left, right) => (left.key < right.key ? -1 : 1))[0];
  const own = placeKeys.get(id);
  const place = holder(input.to);
  if (own == null || !place || !writable.has(id)) return null;
  let above: string | null = null;
  for (const key of placeKeys.values())
    if (key !== null && key > place.key && (above === null || key < above)) above = key;
  const orderKey = pinOrderKeyBetween(place.key, above);
  if (orderKey === null) return null;
  const heir = holder(input.from);
  return [
    { id, orderKey },
    ...(heir && own < heir.key && writable.has(heir.id) ? [{ id: heir.id, orderKey: own }] : []),
  ];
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

export const projectTopicId = (projectName: string) =>
  `${PROJECT_TOPIC_PREFIX}${projectName.toLowerCase()}`;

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
      id: projectTopicId(name),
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
