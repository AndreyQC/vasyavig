#!/usr/bin/env node
// Печатает в stdout секцию CHANGELOG.md для версии X.Y.Z (заголовок
// "## [X.Y.Z] - YYYY-MM-DD" или "## [vX.Y.Z]"). Если секции нет или она
// пустая — ничего не печатает и завершается с кодом 0.
//
// Использование: node scripts/changelog-section.mjs <X.Y.Z> > release-notes.md

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const raw = process.argv[2];
if (!raw) {
  console.error("Использование: node scripts/changelog-section.mjs <X.Y.Z>");
  process.exit(2);
}

const version = raw.replace(/^v/, "");
const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const startRe = new RegExp(`^## \\[v?${escaped}\\](?:\\s+-\\s+.*)?\\s*$`);

const text = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
const lines = text.split(/\r?\n/);

const start = lines.findIndex((line) => startRe.test(line));
if (start === -1) process.exit(0);

let end = lines.findIndex((line, i) => i > start && /^## \[/.test(line));
if (end === -1) end = lines.length;

const body = lines.slice(start + 1, end).join("\n").trim();
if (body) process.stdout.write(body + "\n");
