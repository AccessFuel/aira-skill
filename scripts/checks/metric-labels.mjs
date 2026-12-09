import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function section(markdown, heading) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line === `## ${heading}`);
  if (start === -1) return null;
  let end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join("\n");
}

function definesBoth(text) {
  const orderValue = /average order value\s+is\s+revenue\s*(?:divided by|\/)\s*orders/i.test(text);
  const lifetime = /average lifetime spend\s+is\s+revenue\s*(?:divided by|\/)\s*customers/i.test(text);
  return orderValue && lifetime;
}

function promptFences(prompts) {
  const text = prompts.replace(/\r\n/g, "\n");
  return [...text.matchAll(/```text[ \t]*\n([\s\S]*?)```/g)].map((match) => match[1]);
}

// Locks 10e959e. fa96851 used the bare label AOV in the persona handoff and
// never defined average order value apart from average lifetime spend.
export function checkMetricLabels({ skill, prompts, consoleMap }) {
  const errors = [];

  if (!definesBoth(skill) || !skill.includes("Never substitute or relabel one as the other")) {
    errors.push(
      "metric-aov-lifetime-collapsed: SKILL.md must define average order value as revenue divided by orders and average lifetime spend as revenue divided by customers, and say never to substitute or relabel one as the other.",
    );
  }

  const personas = section(consoleMap, "Personas");
  if (!personas || !definesBoth(personas) || !personas.includes("Keep both labels explicit")) {
    errors.push(
      "metric-aov-lifetime-collapsed: references/console-map.md Personas must define average order value as revenue/orders and average lifetime spend as revenue/customers, and keep both labels explicit.",
    );
  }

  const bare = promptFences(prompts).filter((fence) => /\bAOV\b/.test(fence));
  if (bare.length > 0) {
    errors.push(
      "metric-aov-lifetime-collapsed: references/prompts.md handoff text uses the bare label AOV. Spell out average order value or average lifetime spend so the two are not relabeled as each other.",
    );
  }

  return errors;
}

const brokenAtFa96851 = {
  skill: "Report counts, revenue, and AOV from the tool result.",
  consoleMap: `## Personas

- revenue and AOV, source audiences, type badge Standard or Custom.

## Marketing Studio and campaigns
`,
  prompts: `\`\`\`text
Give it traits grounded in that audience's actual top products, AOV and purchase timing.
\`\`\`
`,
};

function assertDetectorStillSeesTheOldBug() {
  const errors = checkMetricLabels(brokenAtFa96851);
  const defined = {
    skill:
      "Average order value is revenue divided by orders. Average lifetime spend is revenue divided by customers. Never substitute or relabel one as the other.",
    consoleMap:
      "## Personas\n\nAverage order value is revenue/orders. Average lifetime spend is revenue/customers. Keep both labels explicit.\n",
  };
  const crlfFence = checkMetricLabels({
    ...defined,
    prompts: "```text \r\nGround the portrait in AOV and purchase timing.\r\n```\n",
  });
  const seesCrlf = crlfFence.some((error) => error.includes("bare label AOV"));
  if (errors.length < 3 || !seesCrlf) {
    console.error(
      "metric-check-blind: detector no longer flags the fa96851 AOV wording, including a bare AOV inside a fence with trailing space or CRLF.",
    );
    return false;
  }
  return true;
}

function main() {
  const root = process.argv[2] ?? repoRoot;
  const detectorOk = assertDetectorStillSeesTheOldBug();
  const errors = checkMetricLabels({
    skill: readFileSync(join(root, "SKILL.md"), "utf8"),
    prompts: readFileSync(join(root, "references/prompts.md"), "utf8"),
    consoleMap: readFileSync(join(root, "references/console-map.md"), "utf8"),
  });
  for (const error of errors) console.error(error);
  if (!detectorOk || errors.length > 0) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
