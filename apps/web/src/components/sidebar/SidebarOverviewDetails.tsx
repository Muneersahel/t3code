import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { isSubagentShellActive } from "@t3tools/client-runtime/state/thread-subagents";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { formatModelSlugName } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import { part, plural, T, useGT } from "gt-react";
import { CheckIcon, CircleAlertIcon, CircleDashedIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import {
  useAssistantMessageText,
  useDescendantSubagentShells,
  useQuietThreadVisibleTurnItemsValue,
  useThreadStructureValue,
} from "../../state/entities";
import type { SidebarThreadSummary } from "../../types";
import { AgentElapsed } from "../chat/AgentElapsed";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { currentHelpers } from "./sidebarOverview.logic";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

const PREVIEW_SOURCE_LENGTH = 400;
const VISIBLE_HELPERS = 4;

/** The first paragraph as plain text, past any heading above it. */
function previewText(markdown: string): string {
  const source = markdown.slice(0, PREVIEW_SOURCE_LENGTH);
  const paragraph = source
    .split(/\n\s*\n/)
    .find((block) => block.trim() !== "" && !block.trimStart().startsWith("#"));
  return markdownPlainText(paragraph ?? source);
}

type PendingSource = Parameters<typeof derivePendingThreadRequests>[0];

const selectLatestMessageId = (
  rows: ReadonlyArray<{ readonly item: { readonly type: string; readonly id: string } }>,
) => rows.findLast(({ item }) => item.type === "assistant_message")?.item.id;

/** The question or approval the agent waits on, in its own words. */
const selectPendingRequest = (structure: PendingSource | null) => {
  if (structure === null) return null;
  const { approvals, userInputs } = derivePendingThreadRequests(structure);
  return userInputs[0]?.questions[0]?.question ?? approvals[0]?.detail ?? null;
};

/** What the thread asks, waits for or finished with. A running thread shows none, to stay short. */
export function OverviewActivity(props: {
  thread: SidebarThreadSummary;
  status: ThreadListStatus;
  /** The row is on screen, so it may hold the thread's live content. */
  live: boolean;
  /** The status color, for a thread that needs the user. */
  attentionClassName: string | undefined;
}) {
  const gt = useGT();
  const { thread, status } = props;
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  const showsContent = status === "ready" || props.attentionClassName !== undefined;
  const liveRef = props.live && showsContent ? ref : null;
  const messageId = useQuietThreadVisibleTurnItemsValue(liveRef, selectLatestMessageId);
  const message = useAssistantMessageText(liveRef, messageId);
  const request = useThreadStructureValue(liveRef, selectPendingRequest);
  const helpers = currentHelpers(thread.id, useDescendantSubagentShells(ref));
  const awaited = (thread.pendingBackgroundTasks ?? []).find(
    (task) => task.kind !== "subagent" && task.description,
  )?.description;
  const said = previewText(message ?? "");
  const running = helpers.active.length;
  const total = running + helpers.finished.length;
  const text =
    props.attentionClassName !== undefined && request
      ? previewText(request)
      : status === "approval"
        ? gt`Waiting for your approval`
        : status === "waiting" && running > 0
          ? running < total
            ? gt`Waiting for ${{ running }} of ${{ total }} helpers`
            : gt`${plural(
                { running },
                {
                  one: part`Waiting for ${{ running }} helper`,
                  other: part`Waiting for ${{ running }} helpers`,
                },
              )}`
          : status === "waiting" && awaited
            ? gt`Waiting for ${{ awaited }}`
            : said || (status === "input" ? gt`Asked you a question` : "");
  if (!text) return null;
  return (
    <div
      dir="auto"
      className={cn(
        "mt-0.5 line-clamp-2 text-xs/4.5 wrap-anywhere",
        props.attentionClassName ?? "text-sidebar-foreground/75",
      )}
    >
      {text}
    </div>
  );
}

function HelperRow(props: {
  helper: OrchestrationV2ThreadShell;
  environmentId: SidebarThreadSummary["environmentId"];
  providerEntry: SidebarProviderEntry | undefined;
  onOpen: (ref: ScopedThreadRef) => void;
}) {
  const { helper, providerEntry } = props;
  const active = isSubagentShellActive(helper);
  const failed = helper.status === "failed";
  const model = providerEntry?.models.find((entry) => entry.slug === helper.modelSelection.model);
  const title = formatSubagentDisplayTitle(helper.title);
  const startedAt = helper.activityRunStartedAt ?? helper.latestRunStartedAt ?? null;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        props.onOpen(scopeThreadRef(props.environmentId, helper.id));
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-sm py-0.5 text-left text-xs outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="flex h-4 shrink-0 items-center">
        {providerEntry ? (
          <ProviderInstanceIcon
            driverKind={providerEntry.driverKind}
            displayName={providerEntry.displayName}
            acpRegistryAgentId={providerEntry.acpRegistryAgentId}
            acpRegistryIconUrl={providerEntry.acpRegistryIconUrl}
            size="compact"
          />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap gap-x-2">
        <span className="shrink-0 font-medium text-sidebar-foreground/90">
          {model
            ? getTriggerDisplayModelName(model, providerEntry?.driverKind)
            : formatModelSlugName(helper.modelSelection.model)}
        </span>
        <span className="min-w-24 flex-1 truncate text-secondary-label" dir={textDirection(title)}>
          {title}
        </span>
      </span>
      <span className="flex h-4 shrink-0 items-center gap-1 text-secondary-label tabular-nums">
        {active ? (
          <>
            <CircleDashedIcon aria-hidden className="size-3 text-info-foreground" />
            <span className="sr-only">
              <T>Working</T>
            </span>
            <AgentElapsed
              compact
              environmentId={props.environmentId}
              agent={{
                status: "running",
                startedAt: startedAt ? DateTime.formatIso(startedAt) : null,
                completedAt: null,
              }}
            />
          </>
        ) : failed ? (
          <>
            <CircleAlertIcon aria-hidden className="size-3 text-error-foreground" />
            <T>Failed</T>
          </>
        ) : (
          <>
            <CheckIcon aria-hidden className="size-3 text-success-foreground" />
            <T>Done</T>
          </>
        )}
      </span>
    </button>
  );
}

export function OverviewHelpers(props: {
  thread: SidebarThreadSummary;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  onOpen: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [showAll, setShowAll] = useState(false);
  const { thread } = props;
  const { active, finished } = currentHelpers(
    thread.id,
    useDescendantSubagentShells(scopeThreadRef(thread.environmentId, thread.id)),
  );
  const helpers = [...active, ...finished];
  if (helpers.length === 0) return null;
  const shown =
    showAll || helpers.length <= VISIBLE_HELPERS ? helpers : helpers.slice(0, VISIBLE_HELPERS - 1);
  const hidden = helpers.length - shown.length;
  return (
    <div className="mt-1.5 flex flex-col gap-0.5">
      {shown.map((helper) => (
        <HelperRow
          key={helper.id}
          helper={helper}
          environmentId={thread.environmentId}
          providerEntry={props.providerEntryByInstanceId.get(helper.providerInstanceId)}
          onOpen={props.onOpen}
        />
      ))}
      {hidden > 0 ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setShowAll(true);
          }}
          className="w-fit cursor-pointer rounded-sm text-xs text-secondary-label outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {gt`Show ${{ hidden }} more`}
        </button>
      ) : null}
    </div>
  );
}
