#!/usr/bin/env node
// Синхронизация версии Vasyavig во всех местах, откуда её берут сборка и
// инсталляторы: package.json, src-tauri/tauri.conf.json,
// src-tauri/Cargo.toml, src-tauri/Cargo.lock.
//
// Использование: node scripts/set-version.mjs <X.Y.Z> (допускается vX.Y.Z)
// Запускается вручную перед релизным коммитом и в workflow release.yml.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const raw = process.argv[2];
if (!raw) {
  console.error("Использование: node scripts/set-version.mjs <X.Y.Z>");
  process.exit(2);
}

const version = raw.replace(/^v/, "");
// Windows MSI (WiX) принимает в prerelease только числовые идентификаторы
// не больше 65535 — например 0.2.0-1, но не 0.2.0-rc.1.
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(0|[1-9]\d*)(\.(0|[1-9]\d*))*)?$/;
if (!SEMVER.test(version)) {
  console.error(
    `Некорректная версия '${raw}': ожидается X.Y.Z или vX.Y.Z; ` +
      "prerelease для Windows MSI — только числовые идентификаторы (например X.Y.Z-1)",
  );
  process.exit(2);
}
if (version.includes("-")) {
  const parts = version.slice(version.indexOf("-") + 1).split(".");
  if (parts.some((part) => Number(part) > 65535)) {
    console.error("Числовой prerelease-идентификатор не может быть больше 65535 (ограничение Windows MSI)");
    process.exit(2);
  }
}

let changed = 0;

function writeIfChanged(rel, next) {
  const file = path.join(root, rel);
  const prev = fs.readFileSync(file, "utf8");
  if (prev === next) {
    console.log(`= ${rel}: ${version} (без изменений)`);
    return;
  }
  fs.writeFileSync(file, next, "utf8");
  changed += 1;
  console.log(`~ ${rel}: ${version}`);
}

function setJsonVersion(rel) {
  // Проверяем, что файл — валидный JSON, но версию меняем точечно,
  // чтобы не переформатировать остальное содержимое.
  JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
  replaceMatch(rel, /("version"\s*:\s*")([^"]*)(")/, "version");
}

function replaceMatch(rel, re, what) {
  const file = path.join(root, rel);
  const text = fs.readFileSync(file, "utf8");
  if (!re.test(text)) {
    console.error(`Не найден блок версии (${what}) в ${rel}`);
    process.exit(1);
  }
  const next = text.replace(re, (_m, before, _old, after) => before + version + after);
  writeIfChanged(rel, next);
}

setJsonVersion("package.json");
setJsonVersion("src-tauri/tauri.conf.json");
replaceMatch(
  "src-tauri/Cargo.toml",
  /(^\[package\][\s\S]*?^version = ")([^"]+)(")/m,
  "[package].version",
);
replaceMatch(
  "src-tauri/Cargo.lock",
  /(\[\[package\]\]\r?\nname = "vasyavig"\r?\nversion = ")([^"]+)(")/,
  "[[package]] vasyavig",
);

console.log(changed > 0 ? `Версия ${version} установлена (${changed} файл(ов)).` : `Версия уже ${version}.`);
