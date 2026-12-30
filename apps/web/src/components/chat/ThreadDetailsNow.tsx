import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { BotIcon, ChevronDownIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useRightPanelStore } from "../../rightPanelStore";
import { useDescendantSubagentShells, useQuietThreadShell } from "../../state/entities";
import * as Schema from "effect/Schema";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { sidebarProviderEntriesAtom } from "../Sidebar";
import { OverviewHelperCount, OverviewPullRequest } from "../sidebar/SidebarOverviewDetails";
import { currentHelpers, threadPullRequestNeed } from "../sidebar/sidebarOverview.logic";
import type { SidebarProviderEntry } from "../sidebar/SidebarThreadRow";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_CHEVRON_CLASS,
  THREAD_DETAILS_PANEL_ICON_CLASS,
} from "./threadDetailsPanelStyles";

const NO_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();

/** A row that opens to show more. Whether it is open is remembered under `storageKey`. */
export function ThreadDetailsFold(props: {
  storageKey: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  label: string;
  /** What the row shows beside its label while closed. */
  summary?: ReactNode;
  value?: ReactNode;
  /** A value the opened content repeats. */
  closedValue?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useLocalStorage(
    `t3code:thread-details:open:${props.storageKey}`,
    false,
    Schema.Boolean,
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger render={<ThreadDetailsControl />}>
        <props.icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className="shrink-0">{props.label}</span>
          {open ? null : (
            <span className="truncate text-xs font-normal text-muted-foreground">
              {props.summary}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
          {props.value}
          {open ? null : props.closedValue}
          <ChevronDownIcon
            aria-hidden
            className={cn(THREAD_DETAILS_PANEL_CHEVRON_CLASS, !open && "-rotate-90 rtl:rotate-90")}
          />
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>{props.children}</CollapsiblePanel>
    </Collapsible>
  );
}

/** The thread's open pull requests, in the words the sidebar uses for them. */
export function ThreadDetailsPullRequest({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const thread = useQuietThreadShell(threadRef);
  const need = thread && threadPullRequestNeed(thread);
  if (!thread || !need) return null;
  const open = (thread.pullRequests ?? []).filter(
    (link) => link.source !== "stack-dismissed" && link.snapshot?.state === "open",
  );
  return (
    <ThreadDetailsControl
      onClick={() => useRightPanelStore.getState().open(threadRef, "pull-requests")}
    >
      <PullRequestGlyph.pullRequest aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
      <span className="min-w-0 flex-1 truncate">
        {open.length === 1
          ? gt`Pull request #${{ number: open[0]!.number }}`
          : gt`${{ count: open.length }} pull requests`}
      </span>
      {need === "open" ? (
        <span className="text-xs text-muted-foreground">
          {gt({ context: "pull request state" })`Open`}
        </span>
      ) : (
        <OverviewPullRequest need={need} />
      )}
    </ThreadDetailsControl>
  );
}

/** Folds the thread's lineage behind the helpers at work, and shows it as it is without any. */
export function ThreadDetailsHelpers(props: { threadRef: ScopedThreadRef; children: ReactNode }) {
  const gt = useGT();
  const { threadRef } = props;
  const thread = useQuietThreadShell(threadRef);
  const { active } = currentHelpers(threadRef.threadId, useDescendantSubagentShells(threadRef));
  const entries = useAtomValue(sidebarProviderEntriesAtom).get(threadRef.environmentId);
  if (!thread || active.length === 0) return props.children;
  return (
    <ThreadDetailsFold
      storageKey="helpers"
      icon={BotIcon}
      label={gt`Helpers`}
      value={
        <OverviewHelperCount
          thread={thread}
          providerEntryByInstanceId={entries ?? NO_PROVIDER_ENTRIES}
        />
      }
    >
      {props.children}
    </ThreadDetailsFold>
  );
}
