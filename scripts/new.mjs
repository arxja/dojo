#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATES = path.join(ROOT, "templates");
const PROJECTS = path.join(ROOT, "projects");

const templateMeta = {
  vanilla: { kind: "web-static", langs: ["js"] },
  react: { kind: "component", langs: ["ts"] },
  "concept-js": { kind: "concept", langs: ["js"] },
  "concept-ts": { kind: "concept", langs: ["ts"] },
  "web-static": { kind: "web-static", langs: ["js"] },
};

async function listTemplates() {
  const entries = await fs.readdir(TEMPLATES, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const metaFile = path.join(TEMPLATES, entry.name, "template.json");
    try {
      const meta = JSON.parse(await fs.readFile(metaFile, "utf8"));
      console.log(`${entry.name}\t${meta.label}\t${meta.description}`);
    } catch {}
  }
}

function pascal(name) {
  return name
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

async function copyTemplate(source, dest, vars) {
  await fs.mkdir(dest, { recursive: true });
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    if (
      entry.name === "template.json" ||
      entry.name === "node_modules" ||
      entry.name.endsWith("pnpm-lock.yaml") ||
      entry.name.endsWith("package-lock.json") ||
      entry.name.endsWith("yarn.lock")
    )
      continue;
    const sourcePath = path.join(source, entry.name);
    const replacedName = entry.name
      .replace(/\{\{\s*name\s*\}\}/g, vars.name)
      .replace(/\{\{\s*Name\s*\}\}/g, vars.Name)
      .replace(/\{\{\s*lang\s*\}\}/g, vars.lang);
    const destPath = path.join(dest, replacedName);
    if (entry.isDirectory()) await copyTemplate(sourcePath, destPath, vars);
    else {
      const text = await fs.readFile(sourcePath, "utf8");
      const replaced = text
        .replace(/\{\{\s*name\s*\}\}/g, vars.name)
        .replace(/\{\{\s*Name\s*\}\}/g, vars.Name)
        .replace(/\{\{\s*lang\s*\}\}/g, vars.lang);
      await fs.writeFile(destPath, replaced);
    }
  }
}

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit", shell: true });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} exited with code ${code}`)),
    );
  });
}

const args = process.argv.slice(2);
if (!args.length) {
  await listTemplates();
  process.exit(0);
}

let templateName = args[0];
let projectName = args[1];

if (!projectName) {
  const { select, input } = await import("@inquirer/prompts");
  const entries = await fs.readdir(TEMPLATES, { withFileTypes: true });
  const choices = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const meta = JSON.parse(
        await fs.readFile(
          path.join(TEMPLATES, entry.name, "template.json"),
          "utf8",
        ),
      );
      choices.push({
        name: `${meta.label}  ${meta.description}`,
        value: entry.name,
      });
    } catch {}
  }
  templateName = await select({ message: "Pick a template", choices });
  projectName = await input({
    message: "Project name",
    validate: (value) =>
      /^[a-z0-9][a-z0-9-]*$/.test(value) ||
      "Use kebab-case ASCII letters and numbers",
  });
}

if (!templateMeta[templateName])
  throw new Error(`Unknown template: ${templateName}`);
if (!/^[a-z0-9][a-z0-9-]*$/.test(projectName))
  throw new Error("Project name must be kebab-case ASCII");

const source = path.join(TEMPLATES, templateName);
const dest = path.join(PROJECTS, projectName);
try {
  await fs.access(dest);
  throw new Error(`Destination already exists: ${dest}`);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

await fs.mkdir(PROJECTS, { recursive: true });
const meta = JSON.parse(
  await fs.readFile(path.join(source, "template.json"), "utf8"),
);
const mapped = templateMeta[templateName];
await copyTemplate(source, dest, {
  name: projectName,
  Name: pascal(projectName),
  lang: mapped.langs[0],
});

const packageFile = path.join(dest, "package.json");
let pkg = {};
try {
  pkg = JSON.parse(await fs.readFile(packageFile, "utf8"));
} catch {
  pkg = { scripts: {} };
}
pkg.name = `@repo/${projectName}`;
pkg.private = true;
pkg.version = pkg.version || "0.0.0";
pkg.type = "module";
pkg.miniProject = {
  schemaVersion: 1,
  kind: mapped.kind,
  status: "active",
  langs: mapped.langs,
  description: `${pascal(projectName)} mini project`,
};
await fs.writeFile(packageFile, `${JSON.stringify(pkg, null, 2)}\n`);

if (meta.postInstall) await run(meta.postInstall, [], dest);
console.log(`Created projects/${projectName}`);
