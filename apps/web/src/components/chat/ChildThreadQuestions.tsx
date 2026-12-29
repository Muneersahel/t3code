import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT, Var } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  useChildThreadInputs,
  useThreadOutline,
  useThreadStructureValue,
} from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { Button, InlineButton } from "../ui/button";
import { Textarea } from "../ui/textarea";
import type { ChatComposerHandle } from "./ChatComposer";
import { ComposerBanner } from "./ComposerBanner";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { selectPendingRequests } from "./threadSelections";
import { usePendingThreadRequests, usePendingUserInputDraft } from "./usePendingThreadRequests";

type OpenThread = (threadId: ThreadId, environmentId?: EnvironmentId) => void;

function ChildQuestion({
  child,
  stepper,
  onOpenThread,
}: {
  child: EnvironmentThreadShell;
  stepper: ReactNode;
  onOpenThread: OpenThread;
}) {
  const gt = useGT();
  const childRef = scopeThreadRef(child.environmentId, child.id);
  const canRespond = useEnvironmentScope(child.environmentId, AuthOrchestrationOperateScope);
  const [error, setError] = useState<string | null>(null);
  const promptRef = useRef("");
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const requests = usePendingThreadRequests({
    environmentId: child.environmentId,
    activeThreadId: child.id,
    serverProjection: useThreadOutline(childRef)?.projection ?? null,
    pendingRequests: useThreadStructureValue(childRef, selectPendingRequests),
    // Files are attached in the child, where its composer can hold them.
    supportsQuestionAttachments: false,
    composerDraftTarget: childRef,
    setComposerDraftPrompt: useComposerDraftStore((store) => store.setPrompt),
    promptRef,
    composerRef,
    setThreadError: (_threadId, message) => setError(message),
  });
  const request = requests.activePendingUserInput;
  const draft = usePendingUserInputDraft({
    environmentId: child.environmentId,
    activeThreadId: child.id,
    activePendingUserInput: request,
    supportsQuestionAttachments: false,
  });
  const progress = draft.activePendingProgress;
  const question = progress?.activeQuestion;
  if (!request || !progress || !question) return null;

  const isResponding = requests.activePendingIsResponding;
  const canSend =
    canRespond &&
    !isResponding &&
    (progress.isLastQuestion ? progress.isComplete : progress.canAdvance);
  const submit = () => {
    if (!canSend) return;
    setError(null);
    requests.onAdvanceActivePendingUserInput();
  };
  const childLink = (
    <InlineButton onClick={() => onOpenThread(child.id, child.environmentId)}>
      {child.title}
    </InlineButton>
  );
  return (
    <section aria-label={gt`Question from ${{ title: child.title }}`} className="mb-2">
      <ComposerBanner.Root detached variant="info">
        <div className="flex min-w-0 items-center gap-2 ps-5 pe-1.5 pt-1.5 sm:ps-4.5">
          <p className="min-w-0 flex-1 wrap-anywhere font-medium">
            <T>
              Question from <Var>{childLink}</Var>
            </T>
          </p>
          {stepper}
        </div>
        <ComposerPendingUserInputPanel
          pendingUserInputs={requests.pendingUserInputs}
          cwd={child.worktreePath ?? undefined}
          threadRef={childRef}
          disabled={!canRespond}
          respondingRequestIds={isResponding ? [request.requestId] : []}
          answers={draft.activePendingDraftAnswers}
          questionIndex={draft.activePendingQuestionIndex}
          onToggleOption={requests.onSelectActivePendingUserInputOption}
          onAdvance={submit}
          onDismiss={(requestId) => void requests.onDismissUserInput(requestId)}
        />
        <form
          className="flex min-w-0 items-end gap-2 ps-5 pe-4 pt-1.5 pb-2 sm:ps-4.5"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {question.allowCustomAnswer === false ? (
            <span className="flex-1" />
          ) : (
            <Textarea
              rows={1}
              size="sm"
              className="min-w-0 flex-1"
              aria-label={gt`Your answer`}
              placeholder={gt`Type an answer`}
              value={progress.customAnswer}
              disabled={!canRespond || isResponding}
              onChange={(event) =>
                requests.onChangeActivePendingUserInputCustomAnswer(
                  question.id,
                  event.currentTarget.value,
                )
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
                  return;
                }
                event.preventDefault();
                submit();
              }}
            />
          )}
          {progress.questionIndex > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isResponding}
              onClick={requests.onPreviousActivePendingUserInputQuestion}
            >
              {gt({ context: "button that goes to the previous question" })`Previous`}
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={!canSend}>
            {progress.isLastQuestion ? gt`Submit answer` : gt`Next question`}
          </Button>
        </form>
        {error !== null ? (
          <p role="alert" className="px-4 pb-2 text-destructive">
            {error}
          </p>
        ) : null}
      </ComposerBanner.Root>
    </section>
  );
}

/**
 * A subagent's question, answered from its parent. One shows at a time: each takes the digit
 * shortcuts. Adapted from refurnish by maria-rcks (MIT).
 */
export function ChildThreadQuestions({
  threadRef,
  onOpenThread,
}: {
  threadRef: ScopedThreadRef | null;
  onOpenThread: OpenThread;
}) {
  const gt = useGT();
  const [picked, setPicked] = useState<string | null>(null);
  // A side chat has its own composer in the panel beside this one.
  const waiting = useChildThreadInputs(threadRef).filter(
    (child) =>
      child.hasPendingUserInput && !child.hasPendingApprovals && child.lineage.sideChat !== true,
  );
  const keyOf = (child: EnvironmentThreadShell) =>
    scopedThreadKey(scopeThreadRef(child.environmentId, child.id));
  // An answered child leaves the list; the first one still waiting takes its place.
  const index = Math.max(
    0,
    waiting.findIndex((child) => keyOf(child) === picked),
  );
  const child = waiting[index];
  if (!child) return null;
  const step = (delta: 1 | -1) => {
    const next = waiting[(index + delta + waiting.length) % waiting.length];
    if (next) setPicked(keyOf(next));
  };
  return (
    <ChildQuestion
      key={keyOf(child)}
      child={child}
      onOpenThread={onOpenThread}
      stepper={
        waiting.length > 1 ? (
          <span className="flex shrink-0 items-center text-muted-foreground tabular-nums">
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Previous subagent's question`}
              onClick={() => step(-1)}
            >
              <ChevronLeftIcon />
            </Button>
            {index + 1}/{waiting.length}
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Next subagent's question`}
              onClick={() => step(1)}
            >
              <ChevronRightIcon />
            </Button>
          </span>
        ) : null
      }
    />
  );
}
