import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const checksDir = join(dirname(fileURLToPath(import.meta.url)), "checks");
const checks = readdirSync(checksDir)
  .filter((name) => name.endsWith(".mjs"))
  .sort();

if (checks.length === 0) {
  console.error("skill-checks-empty: scripts/checks has no .mjs checks, so nothing ran.");
  process.exit(1);
}

let failed = false;
for (const name of checks) {
  const result = spawnSync(
    process.execPath,
    [join(checksDir, name), ...process.argv.slice(2)],
    { stdio: "inherit" },
  );
  if (result.status !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
