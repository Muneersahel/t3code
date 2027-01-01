import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react";
import { CircleXIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { useDescendantSubagentShells } from "../../state/entities";
import type { SidebarThreadSummary } from "../../types";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { projectIconColorClassName } from "../../projectIconColors";
import { ThreadGroupIcon } from "../ProjectFavicon";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { activeHelpers, type PullRequestNeed } from "./sidebarOverview.logic";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

/** A topic's own icon on a tile of its color, as large as a project's icon. */
export function TopicIconTile(props: { icon: NonNullable<ThreadGroup["icon"]> }) {
  return (
    <span
      className={cn(
        "relative isolate grid size-5 shrink-0 place-items-center overflow-hidden rounded-[25%] before:absolute before:inset-0 before:-z-10 before:bg-current/10",
        projectIconColorClassName(props.icon.kind === "emoji" ? "gray" : props.icon.color),
      )}
    >
      <ThreadGroupIcon icon={props.icon} className="size-3.5" />
    </span>
  );
}

const VISIBLE_HELPER_AGENTS = 3;

/** The agents of the helpers at work now, and how many helpers there are. */
export function OverviewHelperCount(props: {
  thread: SidebarThreadSummary;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
}) {
  const gt = useGT();
  const { thread } = props;
  const active = activeHelpers(
    thread.id,
    useDescendantSubagentShells(scopeThreadRef(thread.environmentId, thread.id)),
  );
  if (active.length === 0) return null;
  const agents = new Map(
    active.flatMap((helper) => {
      const entry = props.providerEntryByInstanceId.get(helper.providerInstanceId);
      return entry ? [[entry.acpRegistryAgentId ?? entry.driverKind, entry] as const] : [];
    }),
  );
  const names = [...agents.values()].map((entry) => entry.displayName).join(", ");
  return (
    <span className="inline-flex shrink-0 items-center text-xs text-secondary-label tabular-nums">
      {[...agents.values()].slice(0, VISIBLE_HELPER_AGENTS).map((entry) => (
        <span
          key={entry.instanceId}
          aria-hidden
          className="grid size-4.5 place-items-center rounded-full bg-sidebar-row-active ring-2 ring-sidebar not-first:-ml-1"
        >
          <ProviderInstanceIcon
            driverKind={entry.driverKind}
            displayName={entry.displayName}
            acpRegistryAgentId={entry.acpRegistryAgentId}
            acpRegistryIconUrl={entry.acpRegistryIconUrl}
            showBadge={false}
            iconClassName="size-3"
          />
        </span>
      ))}
      <span aria-hidden className="ml-1">
        {active.length}
      </span>
      <span className="sr-only">{gt`Helpers at work: ${{ count: active.length }}. ${{ names }}`}</span>
    </span>
  );
}

/** What the thread's pull request waits for. */
export function OverviewPullRequest(props: { need: PullRequestNeed }) {
  const gt = useGT();
  if (props.need === "open")
    return (
      <span className="inline-flex shrink-0 items-center text-info-foreground/80">
        <PullRequestGlyph.pullRequest aria-hidden className="size-3.5" />
        <span className="sr-only">{gt`Pull request open`}</span>
      </span>
    );
  const { Icon, label, className } = {
    merge: {
      Icon: PullRequestGlyph.merged,
      label: gt({ context: "the pull request is ready for the user to merge" })`Merge`,
      className: "text-success-foreground",
    },
    conflict: {
      Icon: PullRequestGlyph.conflicting,
      label: gt({ context: "the pull request has merge conflicts" })`Conflict`,
      className: "text-error-foreground",
    },
    checks: { Icon: CircleXIcon, label: gt`Checks failed`, className: "text-error-foreground" },
  }[props.need];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}
