#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const PROJECTS = path.join(ROOT, "projects");

for (const entry of await fs.readdir(PROJECTS, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === "apps") continue;
  const dir = path.join(PROJECTS, entry.name);
  const pkgFile = path.join(dir, "package.json");
  let pkg;
  try {
    pkg = JSON.parse(await fs.readFile(pkgFile, "utf8"));
  } catch {
    continue;
  }
  if (pkg.miniProject?.kind !== "concept") continue;

  let jsVariant = false;
  let tsVariant = false;
  for (const name of ["main.js", "script.js", "index.js"]) {
    const source = path.join(dir, name);
    try {
      await fs.access(source);
      await fs.mkdir(path.join(dir, "js"), { recursive: true });
      await run("git", ["mv", source, path.join(dir, "js", "main.js")]);
      jsVariant = true;
      break;
    } catch (error) {
      if (error.code !== "ENOENT") {
      }
    }
  }
  for (const name of ["main.ts", "index.ts"]) {
    const source = path.join(dir, name);
    try {
      await fs.access(source);
      await fs.mkdir(path.join(dir, "ts"), { recursive: true });
      await run("git", ["mv", source, path.join(dir, "ts", "main.ts")]);
      tsVariant = true;
      break;
    } catch (error) {}
  }

  pkg.scripts = pkg.scripts || {};
  if (tsVariant) pkg.scripts.start = "bun run ts/main.ts";
  else if (jsVariant) pkg.scripts.start = "node js/main.js";
  if (jsVariant) pkg.scripts["start:js"] = "node js/main.js";

  await fs.writeFile(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
}
