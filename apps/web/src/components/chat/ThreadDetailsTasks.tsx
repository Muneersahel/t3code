import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";
import { CheckIcon, CircleDotIcon, CircleIcon, ListChecksIcon } from "lucide-react";
import { msg, useGT, useMessages, type Msg } from "gt-react";

import { textDirection } from "~/textDirection";
import { cn } from "../../lib/utils";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { type TaskListPlan } from "../../session-logic";
import { ThreadDetailsFold } from "./ThreadDetailsNow";

const STATUS_LABEL = {
  pending: msg({ context: "task step that has not started" })`Pending`,
  running: msg("Running"),
  completed: msg("Completed"),
} satisfies Record<OrchestrationV2PlanStep["status"], string | Msg>;

/** The agent's latest task list. Closed, its row names the current step. */
export function ThreadDetailsTasks({ plan }: { readonly plan: TaskListPlan }) {
  const gt = useGT();
  const m = useMessages();
  const done = plan.steps.filter((step) => step.status === "completed").length;
  const current =
    plan.steps.find((step) => step.status === "running") ??
    plan.steps.find((step) => step.status === "pending");
  const label = current?.text ?? gt`All done`;
  return (
    <ThreadDetailsFold
      storageKey="tasks"
      icon={ListChecksIcon}
      label={gt`Tasks`}
      summary={<span dir={textDirection(label)}>{label}</span>}
      value={
        <span
          className={done === plan.steps.length ? "text-success-foreground" : "text-foreground/80"}
        >
          {done} / {plan.steps.length}
        </span>
      }
    >
      <ul
        data-thread-details-task-list
        aria-keyshortcuts="Space Shift+Space"
        className="relative flex max-h-48 flex-col overflow-y-auto text-xs"
      >
        {plan.steps.map((step) => (
          <li key={step.id} className="flex min-w-0 items-start gap-2 px-2.5 py-1">
            <span
              aria-hidden
              className={cn(
                "flex h-4 shrink-0 items-center [&>svg]:size-3.5",
                step.status === "completed"
                  ? "text-success"
                  : step.status === "running"
                    ? "text-primary"
                    : "text-muted-foreground/40",
              )}
            >
              {step.status === "completed" ? (
                <CheckIcon />
              ) : step.status === "running" ? (
                <CircleDotIcon />
              ) : (
                <CircleIcon />
              )}
            </span>
            <span
              className={cn(
                "min-w-0 flex-1 wrap-anywhere",
                step.status === "completed"
                  ? "text-muted-foreground/60"
                  : step.status === "running"
                    ? "text-foreground/90"
                    : "text-muted-foreground",
              )}
            >
              <span className="sr-only">{m(STATUS_LABEL[step.status])}: </span>
              {step.text}
            </span>
            {step.durationMs !== undefined ? (
              <span className="shrink-0 text-3xs/4 text-muted-foreground/50 tabular-nums">
                {formatDuration(step.durationMs, m)}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </ThreadDetailsFold>
  );
}
