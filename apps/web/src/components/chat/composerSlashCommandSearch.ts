import { isInlineComposerCommand } from "@t3tools/client-runtime/composer-editor/trigger-continuation";
import { foldSearchText } from "@t3tools/shared/path";
import {
  insertRankedSearchResult,
  normalizeSearchQuery,
  scoreQueryMatch,
} from "@t3tools/shared/searchRanking";

import type { ComposerCommandItem } from "./ComposerCommandMenu";
import { scoreProviderSkill } from "../../providerSkillSearch";

type SlashSearchItem = Extract<
  ComposerCommandItem,
  { type: "slash-command" | "provider-slash-command" | "skill" }
>;

export function slashCommandItemsForPromptPosition(
  items: ReadonlyArray<SlashSearchItem>,
  isAtPromptStart: boolean,
): SlashSearchItem[] {
  if (isAtPromptStart) {
    return [...items];
  }
  return items.filter(
    (item) =>
      item.type === "skill" ||
      (item.type === "slash-command" && isInlineComposerCommand(item.command)),
  );
}

function scoreSlashCommandItem(item: SlashSearchItem, query: string): number | null {
  if (item.type === "skill") {
    if (query === "skill") {
      return 0;
    }
    const skillQuery = query.startsWith("skill:") ? query.slice("skill:".length) : query;
    const skillScore = skillQuery ? scoreProviderSkill(item.skill, skillQuery) : 0;
    if (skillScore !== null) {
      return skillScore;
    }
    return "skill".startsWith(query) ? Number.MAX_SAFE_INTEGER : null;
  }

  const name = item.type === "slash-command" ? item.command : item.command.name;
  const isExactName = name.normalize("NFC").toLowerCase() === query.normalize("NFC");
  const description = foldSearchText(item.description);
  const commandQuery = foldSearchText(query);

  const scores = [
    scoreQueryMatch({
      value: foldSearchText(name),
      query: commandQuery,
      // "/résumé" typed in full must rank above "/resume".
      exactBase: isExactName ? 0 : 1,
      prefixBase: 2,
      boundaryBase: 4,
      includesBase: 6,
      fuzzyBase: 100,
      boundaryMarkers: ["-", "_", "/"],
    }),
    scoreQueryMatch({
      value: description,
      query: commandQuery,
      exactBase: 20,
      prefixBase: 22,
      boundaryBase: 24,
      includesBase: 26,
    }),
  ].filter((score): score is number => score !== null);

  if (scores.length === 0) {
    return null;
  }

  return Math.min(...scores);
}

export function searchSlashCommandItems(
  items: ReadonlyArray<SlashSearchItem>,
  query: string,
): SlashSearchItem[] {
  const normalizedQuery = normalizeSearchQuery(query, { trimLeadingPattern: /^\/+/ });
  if (!normalizedQuery) {
    return [...items];
  }

  const ranked: Array<{
    item: SlashSearchItem;
    score: number;
    tieBreaker: string;
  }> = [];

  for (const item of items) {
    const score = scoreSlashCommandItem(item, normalizedQuery);
    if (score === null) {
      continue;
    }

    insertRankedSearchResult(
      ranked,
      {
        item,
        score,
        tieBreaker:
          item.type === "slash-command"
            ? `0\u0000${item.command}`
            : item.type === "provider-slash-command"
              ? `1\u0000${item.command.name}\u0000${item.provider}`
              : `2\u0000${item.skill.name}\u0000${item.provider}`,
      },
      Number.POSITIVE_INFINITY,
    );
  }

  return ranked.map((entry) => entry.item);
}

export type SlashMenuGroup = "skills" | "commands";

const GROUP_PREVIEW_COUNT = 4;
const FIRST_COMMANDS = ["model", "clear", "compact", "side"];

const commandName = (item: SlashSearchItem) =>
  item.type === "slash-command" ? item.command : item.type === "skill" ? "" : item.command.name;

/**
 * The menu before anything is typed: a few skills and commands, each group with a row that opens
 * the rest. Recently used ones come first. An opened group lists alone.
 */
export function groupSlashMenuItems(
  items: ReadonlyArray<SlashSearchItem>,
  recentIds: readonly string[],
  opened: SlashMenuGroup | null,
  labels: Readonly<Record<SlashMenuGroup, { readonly heading: string; readonly all: string }>>,
): ComposerCommandItem[] {
  const recency = (item: SlashSearchItem) => {
    const index = recentIds.indexOf(item.id);
    return index === -1 ? recentIds.length : index;
  };
  const place = (item: SlashSearchItem) => {
    const index = FIRST_COMMANDS.indexOf(commandName(item));
    return index === -1 ? FIRST_COMMANDS.length : index;
  };
  const groups = {
    skills: items.filter((item) => item.type === "skill"),
    commands: items.filter((item) => item.type !== "skill"),
  };
  return (["skills", "commands"] as const).flatMap((group): ComposerCommandItem[] => {
    if (opened !== null && opened !== group) return [];
    const sorted = groups[group].toSorted(
      (left, right) => recency(left) - recency(right) || place(left) - place(right),
    );
    // One hidden item would take no less room than the row that shows it.
    const folds = opened === null && sorted.length > GROUP_PREVIEW_COUNT + 1;
    const { heading, all } = labels[group];
    return [
      ...(folds ? sorted.slice(0, GROUP_PREVIEW_COUNT) : sorted).map((item, index) => ({
        ...item,
        grouped: true,
        ...(index === 0 ? { heading } : {}),
      })),
      ...(folds
        ? [{ id: `more:${group}`, type: "more" as const, group, label: all, description: "" }]
        : []),
    ];
  });
}
