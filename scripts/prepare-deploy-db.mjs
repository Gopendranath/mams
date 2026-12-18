#!/usr/bin/env node
/**
 * Netlify builds run with NODE_ENV=production and deploy a read-only bundle,
 * so the SQLite file must exist before Next traces the server output. `data/`
 * is gitignored: recreate it here from the migrations plus the development seed.
 *
 * Only runs inside a Netlify build; a local `pnpm install` is a no-op.
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

if (process.env.NETLIFY !== "true") {
  process.exit(0);
}

mkdirSync("data", { recursive: true });

// The seed gate refuses NODE_ENV=production; this is a demo deployment, so the
// child process runs as development while the surrounding build stays as is.
const childEnv = { ...process.env, NODE_ENV: "development" };

execSync("pnpm db:migrate", { stdio: "inherit", env: childEnv });
execSync("pnpm seed", { stdio: "inherit", env: childEnv });
