import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function section(markdown, heading) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line === `## ${heading}`);
  if (start === -1) {
    return { error: `missing-section: expected ## ${heading}` };
  }
  let end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  if (end === -1) end = lines.length;
  return { text: lines.slice(start + 1, end).join("\n") };
}

function textFence(sectionText) {
  const match = sectionText.match(/```text\n([\s\S]*?)```/);
  return match ? match[1] : null;
}

// Locks 10e959e. fa96851 told agents to recover audiences, personas, and
// campaigns by name and omitted saved IDs from the handoff templates.
export function checkHandoffs({ skill, prompts, pageTools }) {
  const errors = [];

  const persona = section(prompts, "Create a persona");
  const campaign = section(prompts, "Campaign draft");
  const chain = section(prompts, "Chaining a full journey");
  for (const part of [persona, campaign, chain]) {
    if (part.error) errors.push(`handoff-prompt-missing-saved-id: references/prompts.md ${part.error}`);
  }

  if (persona.text) {
    const template = textFence(persona.text);
    if (!template || !template.includes("<audience ID>")) {
      errors.push(
        "handoff-prompt-missing-saved-id: references/prompts.md persona template has no saved audience ID. Write it as (ID: <audience ID>), not the audience name alone.",
      );
    }
  }

  if (campaign.text) {
    const template = textFence(campaign.text);
    if (!template || !template.includes("<audience ID>") || !template.includes("<persona ID>")) {
      errors.push(
        "handoff-prompt-missing-saved-id: references/prompts.md campaign template must name the saved audience as (ID: <audience ID>) and the saved persona as (ID: <persona ID>). Names are labels only.",
      );
    }
  }

  if (chain.text) {
    const readsName = [
      "read the saved audience name",
      "read the persona name",
      "read the campaign name",
    ].filter((phrase) => chain.text.includes(phrase));
    const carriesIds =
      chain.text.includes("saved audience ID") &&
      chain.text.includes("persona ID") &&
      chain.text.includes("campaign ID");
    if (readsName.length > 0 || !carriesIds) {
      errors.push(
        "handoff-chain-reads-name-not-id: references/prompts.md chaining must read the saved audience ID, persona ID, and campaign ID forward. Do not read the audience, persona, or campaign back by name.",
      );
    }
  }

  if (!skill.includes("both saved IDs")) {
    errors.push(
      "handoff-skill-drops-saved-ids: SKILL.md must carry both saved IDs into the campaign step after the persona is generated from the audience ID.",
    );
  }

  if (!pageTools.includes("do not recover them by name")) {
    errors.push(
      "handoff-page-tool-recovers-by-name: references/page-tools.md must say to carry saved object IDs and not recover them by name when the console returns an ID.",
    );
  }

  return errors;
}

const brokenAtFa96851 = {
  skill: "Chain only requested steps: read the saved audience before creating its persona.",
  prompts: `## Create a persona

\`\`\`text
Generate a persona from the audience "<audience name>".
\`\`\`

## Campaign draft

\`\`\`text
Create a campaign targeting the audience "<audience>" and written for @<Persona name>.
\`\`\`

## Chaining a full journey

2. Audience → user sends → read the saved audience name and count from the reply.
3. Persona → user sends → read the persona name from the reply or \`/personas\`.
4. Campaign (\`agent=marketing\`) → user sends → read the campaign name from the reply.
`,
  pageTools: "Carry the saved object to the next step.",
};

function assertDetectorStillSeesTheOldBug() {
  const errors = checkHandoffs(brokenAtFa96851);
  const codes = [
    "handoff-prompt-missing-saved-id",
    "handoff-chain-reads-name-not-id",
    "handoff-skill-drops-saved-ids",
    "handoff-page-tool-recovers-by-name",
  ];
  const missing = codes.filter((code) => !errors.some((error) => error.startsWith(code)));
  if (missing.length > 0) {
    console.error(
      `handoff-check-blind: detector no longer flags the fa96851 handoff wording (${missing.join(", ")}).`,
    );
    return false;
  }
  return true;
}

function readRoot(root) {
  return {
    skill: readFileSync(join(root, "SKILL.md"), "utf8"),
    prompts: readFileSync(join(root, "references/prompts.md"), "utf8"),
    pageTools: readFileSync(join(root, "references/page-tools.md"), "utf8"),
  };
}

function main() {
  const root = process.argv[2] ?? repoRoot;
  const detectorOk = assertDetectorStillSeesTheOldBug();
  const errors = checkHandoffs(readRoot(root));
  for (const error of errors) console.error(error);
  if (!detectorOk || errors.length > 0) process.exit(1);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main();
