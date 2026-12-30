import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { groupSlashMenuItems } from "./composerSlashCommandSearch";

const provider = ProviderDriverKind.make("claudeAgent");
const skill = (name: string) => ({
  id: `skill:${name}`,
  type: "skill" as const,
  provider,
  skill: { name, path: `/skills/${name}`, enabled: true },
  label: name,
  description: "",
});
const command = (name: string) => ({
  id: `command:${name}`,
  type: "provider-slash-command" as const,
  provider,
  command: { name },
  label: `/${name}`,
  description: "",
});
const labels = {
  skills: { heading: "Skills", all: "All skills" },
  commands: { heading: "Commands", all: "All commands" },
};
const items = [
  ...["usage", "side", "model", "compact", "clear", "fork"].map(command),
  ...["a", "b", "c", "d", "e", "f"].map(skill),
];
const ids = (list: ReturnType<typeof groupSlashMenuItems>) => list.map((item) => item.id);

it("previews skills and commands under headings, the recently used first", () => {
  const menu = groupSlashMenuItems(items, ["command:fork", "skill:e"], null, labels);
  expect(ids(menu)).toEqual([
    "skill:e",
    "skill:a",
    "skill:b",
    "skill:c",
    "more:skills",
    "command:fork",
    "command:model",
    "command:clear",
    "command:compact",
    "more:commands",
  ]);
  expect(menu.flatMap((item) => item.heading ?? [])).toEqual(["Skills", "Commands"]);
});

it("lists an opened group alone and in full", () => {
  expect(ids(groupSlashMenuItems(items, [], "skills", labels))).toEqual(
    ["a", "b", "c", "d", "e", "f"].map((name) => `skill:${name}`),
  );
});

it("shows a short group whole", () => {
  expect(ids(groupSlashMenuItems(["a", "b", "c", "d", "e"].map(skill), [], null, labels))).toEqual(
    ["a", "b", "c", "d", "e"].map((name) => `skill:${name}`),
  );
});
