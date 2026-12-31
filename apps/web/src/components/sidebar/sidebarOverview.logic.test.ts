import { GitRefName, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import {
  currentHelpers,
  foldedTopicThreads,
  isProjectTopic,
  latestFirstInTopics,
  overviewShortcuts,
  storedThread,
  storedThreadGroup,
  pressingPullRequest,
  threadPullRequestNeed,
  topicMoveKeys,
  withProjectTopics,
} from "./sidebarOverview.logic";

describe("withProjectTopics", () => {
  const shop = ProjectId.make("shop");
  const group = { id: "g", name: "Shop" };
  const nameOf = (thread: { projectId: string }) => thread.projectId;

  it("lists an ungrouped thread under its project without storing a group", () => {
    const grouped = makeThreadFixture({ id: ThreadId.make("a"), projectId: shop, group });
    const loose = makeThreadFixture({ id: ThreadId.make("b"), projectId: shop });
    const other = makeThreadFixture({ id: ThreadId.make("c"), projectId: ProjectId.make("docs") });
    const threads = [grouped, loose, other];
    const listed = withProjectTopics(threads, nameOf);

    expect(listed.map((thread) => thread.group?.name)).toEqual(["Shop", "Shop", "docs"]);
    expect(listed[1]!.group?.id).toBe("g");
    expect(isProjectTopic(listed[2]!.group!.id)).toBe(true);
    expect(listed.map(storedThreadGroup)).toEqual([group, null, null]);
    expect(listed.map(storedThread)).toEqual(threads);
    // Rows are memoized on the thread object.
    expect(withProjectTopics(threads, nameOf)[2]).toBe(listed[2]);
  });

  it("leaves settled and snoozed threads as they are", () => {
    const settled = makeThreadFixture({ projectId: shop, settledOverride: "settled" });
    const snoozed = makeThreadFixture({
      projectId: shop,
      snoozedAt: "2026-01-01T00:00:00.000Z",
      snoozedUntil: "2999-01-01T00:00:00.000Z",
    });
    expect(withProjectTopics([settled, snoozed], nameOf)).toEqual([settled, snoozed]);
  });
});

it("shows helpers that finished beside a running one, not those from earlier work", () => {
  const parent = ThreadId.make("parent");
  const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, minute));
  const helper = (id: string, startedAt: number, completedAt: number | null) => ({
    ...makeThreadFixture({ id: ThreadId.make(id) }).source,
    lineage: {
      rootThreadId: parent,
      parentThreadId: parent,
      relationshipToParent: "subagent" as const,
    },
    status: completedAt === null ? ("running" as const) : ("completed" as const),
    activityRunStatus: completedAt === null ? ("running" as const) : null,
    activityRunStartedAt: completedAt === null ? at(startedAt) : null,
    latestRunCompletedAt: completedAt === null ? null : at(completedAt),
  });
  const earlier = helper("earlier", 0, 5);
  const beside = helper("beside", 10, 12);
  const running = helper("running", 10, null);
  const native = (id: string, createdAt: number) => ({
    ...helper(id, 0, 0),
    createdAt: at(createdAt),
    latestRunCompletedAt: null,
  });

  const both = currentHelpers(parent, [
    earlier,
    beside,
    running,
    native("native-earlier", 2),
    native("native-beside", 10),
  ]);
  expect(both.active.map(({ id }) => id)).toEqual(["running"]);
  expect(both.finished.map(({ id }) => id)).toEqual(["beside", "native-beside"]);
  expect(currentHelpers(parent, [earlier, beside])).toEqual({ active: [], finished: [] });
});

it("lists a topic's latest thread first, below its pinned ones, and leaves topics in place", () => {
  const thread = (id: string, name: string | null, day: number, pinnedAt: string | null = null) =>
    makeThreadFixture({
      id: ThreadId.make(id),
      pinnedAt,
      group: name === null ? null : { id: name, name },
      latestUserMessageAt: `2026-01-0${day}T00:00:00.000Z`,
    });
  const listed = latestFirstInTopics([
    thread("shop-old", "shop", 1),
    thread("shop-pinned", "shop", 1, "2026-01-02T00:00:00.000Z"),
    thread("shop-new", "shop", 5),
    thread("docs-old", "docs", 2),
    thread("docs-new", "docs", 9),
    thread("loose-old", null, 1),
    thread("loose-new", null, 9),
  ]);
  expect(listed.map(({ id }) => id)).toEqual([
    "shop-pinned",
    "shop-new",
    "shop-old",
    "docs-new",
    "docs-old",
    "loose-old",
    "loose-new",
  ]);
});

it("folds a long topic to its pinned, latest and open threads", () => {
  const thread = (id: string, day: number, pinnedAt: string | null = null) =>
    makeThreadFixture({
      id: ThreadId.make(id),
      pinnedAt,
      latestUserMessageAt: `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    });
  const members = [
    thread("oldest", 1),
    thread("pinned", 1, "2026-01-02T00:00:00.000Z"),
    ...[2, 3, 4, 5, 6, 7].map((day) => thread(`day-${day}`, day)),
  ];
  const ids = (openId: string | null) =>
    [...foldedTopicThreads(members, openId)].map(({ id }) => id).toSorted();

  expect(ids(null)).toEqual(["day-2", "day-3", "oldest"]);
  expect(ids("oldest")).toEqual(["day-2", "day-3"]);
  // Two rows would fold, one of them open: the button would save nothing.
  expect(foldedTopicThreads(members.slice(0, 7), "oldest").size).toBe(0);
});

it("moves a thread between topics without moving either topic", () => {
  const placeKeys = new Map([
    ["a1", "b"],
    ["a2", "k"],
    ["b1", "d"],
    ["b2", "x"],
  ]);
  const move = (id: string, from: string[], to: string[]) => {
    const keys = topicMoveKeys({ id, from, to, placeKeys, writable: new Set(placeKeys.keys()) });
    const after = new Map(placeKeys);
    for (const assignment of keys!) after.set(assignment.id, assignment.orderKey);
    return (...ids: string[]) => ids.map((other) => after.get(other)!).toSorted()[0];
  };
  // "a1" holds its topic's place. No key fits between "a2" and "b1".
  const left = move("a1", ["a1", "a2"], ["b1", "b2"]);
  expect([left("a2"), left("a1", "b1", "b2")]).toEqual(["b", "d"]);
  const right = move("b2", ["b1", "b2"], ["a1", "a2"]);
  expect([right("a1", "a2", "b2"), right("b1")]).toEqual(["b", "d"]);
});

describe("overview shortcuts", () => {
  type Snapshot = NonNullable<ThreadPullRequestLink["snapshot"]>;
  const pullRequest = (snapshot: Partial<Snapshot>): ThreadPullRequestLink => ({
    host: "github.com",
    repository: "shop/app",
    number: 1,
    url: "https://github.com/shop/app/pull/1",
    source: "created",
    linkedAt: "2026-01-01T00:00:00.000Z",
    stack: null,
    snapshot: {
      state: "open",
      title: "Change",
      headBranch: GitRefName.make("change"),
      baseBranch: GitRefName.make("main"),
      isDraft: false,
      updatedAt: null,
      syncedAt: "2026-01-01T00:00:00.000Z",
      mergeability: "mergeable",
      ...snapshot,
    },
  });
  const needOf = (...snapshots: ReadonlyArray<Partial<Snapshot>>) =>
    threadPullRequestNeed(makeThreadFixture({ pullRequests: snapshots.map(pullRequest) }));

  it.each([
    ["merge", { checksState: "passing" }],
    // A repository without checks reports none.
    ["merge", { checksState: null }],
    ["conflict", { mergeability: "conflicting" }],
    ["checks", { checksState: "failing" }],
    ["open", { checksState: "pending" }],
    ["open", { mergeability: "unknown" }],
    ["open", { reviewDecision: "review-required" }],
    ["open", { isDraft: true, mergeability: "conflicting" }],
    [null, { state: "merged" }],
  ] as const)("reads %s from %o", (need, snapshot) => {
    expect(needOf(snapshot)).toBe(need);
  });

  it("shows the most pressing pull request, and waits while the agent works or asks", () => {
    const conflict = { ...pullRequest({ mergeability: "conflicting" }), number: 2 };
    expect(
      pressingPullRequest(makeThreadFixture({ pullRequests: [pullRequest({}), conflict] })),
    ).toEqual({ link: conflict, need: "conflict" });
    expect(
      threadPullRequestNeed(
        makeThreadFixture({ pullRequests: [pullRequest({})], hasPendingUserInput: true }),
      ),
    ).toBe("open");
  });

  it("lists what needs the user, then what runs, then the four latest and any unread", () => {
    const thread = (id: string, day: number, overrides = {}) =>
      makeThreadFixture({
        id: ThreadId.make(id),
        latestUserMessageAt: `2026-01-0${day}T00:00:00.000Z`,
        ...overrides,
      });
    const threads = [
      thread("held", 1),
      ...[2, 3, 4, 5, 6].map((day) => thread(`day-${day}`, day)),
      thread("runs", 1),
      thread("asks", 1, { hasPendingUserInput: true }),
      thread("ready", 1, { pullRequests: [pullRequest({})] }),
    ];
    const lists = (heldId: string | null) => {
      const { needsYou, live, recent } = overviewShortcuts(
        threads,
        ({ id }) => id === "runs" || id === "asks",
        ({ id }) => id === heldId,
      );
      return [needsYou, live, recent].map((list) => list.map(({ id }) => id));
    };
    expect(lists(null)).toEqual([
      ["asks", "ready"],
      ["runs"],
      ["day-6", "day-5", "day-4", "day-3"],
    ]);
    expect(lists("held")[2]).toEqual(["day-6", "day-5", "day-4", "held"]);
  });
});
