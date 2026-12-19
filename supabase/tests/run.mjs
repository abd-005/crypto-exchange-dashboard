// Runs every RLS fixture in this folder against a throwaway/direct Postgres URL.
// Each file begins a transaction and rolls it back, so no rows survive.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required (use a local Supabase or throwaway DB, direct connection).");
  process.exit(1);
}

const files = readdirSync(dir).filter((f) => /^0\d{3}.*_rls\.sql$/.test(f)).sort();
if (!files.length) {
  console.error("No *_rls.sql fixtures found.");
  process.exit(1);
}

for (const file of files) {
  console.log(`\n== ${file} ==`);
  const result = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-f", path.join(dir, file)], { stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`${file} failed`);
    process.exit(result.status ?? 1);
  }
}
console.log(`\n${files.length} RLS fixtures passed.`);
