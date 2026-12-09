import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function section(markdown, heading) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line === `## ${heading}`);
  if (start === -1) {
    return { error: `missing-section: expected ## ${heading}` };
  }
  let end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  if (end === -1) end = lines.length;
  return { text: lines.slice(start + 1, end).join("\n") };
}

function textFence(sectionText) {
  const match = sectionText.replace(/\r\n/g, "\n").match(/```text[ \t]*\n([\s\S]*?)```/);
  return match ? match[1] : null;
}

function namesSavedId(template, noun, slot) {
  if (!template) return false;
  return new RegExp(`${noun}\\b[^\\n]{0,160}\\(ID:\\s*${slot}\\)`, "i").test(template);
}

function numberedSteps(chain) {
  const steps = new Map();
  let current = null;
  for (const line of chain.replace(/\r\n/g, "\n").split("\n")) {
    const match = line.match(/^(\d+)\.\s*(.*)$/);
    if (match) {
      current = match[1];
      steps.set(current, match[2]);
    } else if (current) {
      steps.set(current, `${steps.get(current)} ${line.trim()}`.trim());
    }
  }
  return steps;
}

// Locks 10e959e. fa96851 told agents to recover audiences, personas, and
// campaigns by name and omitted saved IDs from the handoff templates.
export function checkHandoffs({ skill, prompts, pageTools }) {
  const errors = [];

  const persona = section(prompts, "Create a persona");
  const campaign = section(prompts, "Campaign draft");
  const chain = section(prompts, "Chaining a full journey");

  if (persona.error || !namesSavedId(textFence(persona.text ?? ""), "audience", "<audience ID>")) {
    errors.push(
      "handoff-persona-prompt-missing-saved-id: references/prompts.md persona template must target the saved audience in the same clause, as (ID: <audience ID>), not by name alone.",
    );
  }

  const campaignTemplate = textFence(campaign.text ?? "");
  if (
    campaign.error ||
    !namesSavedId(campaignTemplate, "audience", "<audience ID>") ||
    !namesSavedId(campaignTemplate, "persona", "<persona ID>")
  ) {
    errors.push(
      "handoff-campaign-prompt-missing-saved-id: references/prompts.md campaign template must target the saved audience as (ID: <audience ID>) and the saved persona as (ID: <persona ID>) in those clauses. Names are labels only.",
    );
  }

  const steps = chain.error ? new Map() : numberedSteps(chain.text);
  const audienceStep = steps.get("2") ?? "";
  const personaStep = steps.get("3") ?? "";
  const campaignStep = steps.get("4") ?? "";
  const chainBroken =
    chain.error ||
    !/audience ID/i.test(audienceStep) ||
    /audience name/i.test(audienceStep) ||
    !/persona ID/i.test(personaStep) ||
    /persona name/i.test(personaStep) ||
    !/campaign ID|both saved IDs/i.test(campaignStep) ||
    /campaign name/i.test(campaignStep);
  if (chainBroken) {
    errors.push(
      "handoff-chain-reads-name-not-id: references/prompts.md steps 2, 3, and 4 must each carry the saved audience ID, persona ID, and campaign ID. Do not read any of those objects back by name.",
    );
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

const keptSkill = {
  skill: "Create the campaign with both saved IDs.",
  pageTools: "do not recover them by name when the console returns an ID.",
};

function hasCode(errors, code) {
  return errors.some((error) => error.startsWith(code));
}

function assertDetectorStillSeesTheOldBug() {
  const errors = checkHandoffs(brokenAtFa96851);
  const codes = [
    "handoff-persona-prompt-missing-saved-id",
    "handoff-campaign-prompt-missing-saved-id",
    "handoff-chain-reads-name-not-id",
    "handoff-skill-drops-saved-ids",
    "handoff-page-tool-recovers-by-name",
  ];
  const missing = codes.filter((code) => !hasCode(errors, code));

  const empty = checkHandoffs({
    ...keptSkill,
    prompts: "## Create a persona\n\n## Campaign draft\n\n## Chaining a full journey\n",
  });
  const emptyMisses = [
    "handoff-persona-prompt-missing-saved-id",
    "handoff-campaign-prompt-missing-saved-id",
    "handoff-chain-reads-name-not-id",
  ].filter((code) => !hasCode(empty, code));

  const footnote = checkHandoffs({
    ...keptSkill,
    prompts: `## Create a persona

\`\`\`text
Generate a persona from the saved audience "<audience name>" (ID: <audience ID>).
\`\`\`

## Campaign draft

\`\`\`text
Create a campaign targeting the audience "<audience>" and written for @<Persona name>. Note <audience ID> and <persona ID>.
\`\`\`

## Chaining a full journey

2. Audience → read the saved audience ID.
3. Persona → read the final persona ID.
4. Campaign → read the campaign ID.
`,
  });
  const footnoteOk =
    hasCode(footnote, "handoff-campaign-prompt-missing-saved-id") &&
    !hasCode(footnote, "handoff-persona-prompt-missing-saved-id") &&
    !hasCode(footnote, "handoff-chain-reads-name-not-id");

  if (missing.length > 0 || emptyMisses.length > 0 || !footnoteOk) {
    console.error(
      `handoff-check-blind: detector no longer flags the fa96851 handoff wording (missing ${missing.join(", ") || "none"}; empty ${emptyMisses.join(", ") || "none"}; footnote ${footnoteOk}).`,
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

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
