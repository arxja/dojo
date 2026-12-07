#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import Ajv from "ajv";

const ROOT = path.resolve(import.meta.dirname, "..");
const schema = JSON.parse(
  await fs.readFile(
    path.join(ROOT, "schemas", "mini-project.schema.json"),
    "utf8",
  ),
);
const ajv = new Ajv({ allErrors: true, strict: false });
const validate = ajv.compile(schema);
const projectsDir = path.join(ROOT, "projects");
let failed = false;

for (const entry of await fs.readdir(projectsDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === "apps") continue;
  const pkgFile = path.join(projectsDir, entry.name, "package.json");
  const pkg = JSON.parse(await fs.readFile(pkgFile, "utf8"));
  if (!validate(pkg.miniProject)) {
    failed = true;
    console.error(
      `${entry.name}: ${ajv.errorsText(validate.errors, { separator: "; " })}`,
    );
  }
}

if (failed) process.exit(1);
console.log("All mini-project manifests are valid.");
