#!/usr/bin/env node
// slidev の runtime の package.json の override が新しいとき、pnpm-workspace.yaml と pnpm-lock.yaml の同じキーを同じ値にする。
// Dependabot は runtime の package.json だけを上げ、runtime-install.test.ts が食い違いで落ちるため (#1077)。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const RUNTIME = 'plugins/pecot-visual/assets/slidev/runtime/package.json';
const WORKSPACE = 'pnpm-workspace.yaml';
const LOCK = 'pnpm-lock.yaml';
const CARET = /^\^(\d+)\.(\d+)\.(\d+)$/;
const ENTRY = /^ {2}(?!#)(.+?):\s+(.+?)\s*$/;

function read(rel) {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
  } catch (e) {
    console.error(`error: cannot read ${rel}: ${e.code ?? e.message}`);
    process.exit(1);
  }
}

const unquote = (s) => s.replace(/^(['"])(.*)\1$/, '$2');

// overrides: の区画の行を、キーごとの行番号と値にする。区画は次の字下げの無い行で終わる。
function overridesBlock(lines, start, end) {
  const head = lines.findIndex((l, i) => i >= start && i < end && l === 'overrides:');
  const entries = new Map();
  if (head < 0) return entries;
  for (let i = head + 1; i < end; i++) {
    if (lines[i] !== '' && !lines[i].startsWith(' ')) break;
    const m = ENTRY.exec(lines[i]);
    if (m) entries.set(unquote(m[1]), { index: i, value: unquote(m[2]) });
  }
  return entries;
}

// lock は packageManagerDependencies の文書と依存の文書に分かれる。settings: を持つ文書の overrides: だけを見る。
function lockRange(lines) {
  const starts = lines.flatMap((l, i) => (l === '---' ? [i] : []));
  const bounds = starts.length ? starts.map((s, n) => [s, starts[n + 1] ?? lines.length]) : [[0, lines.length]];
  return bounds.find(([s, e]) => lines.slice(s, e).includes('settings:')) ?? [0, lines.length];
}

function compareCaret(a, b) {
  const x = CARET.exec(a).slice(1).map(Number);
  const y = CARET.exec(b).slice(1).map(Number);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

let runtime;
try {
  runtime = JSON.parse(read(RUNTIME)).overrides ?? {};
} catch (e) {
  console.error(`error: cannot parse ${RUNTIME}: ${e.message}`);
  process.exit(1);
}

const wsText = read(WORKSPACE);
const lockText = read(LOCK);
const wsLines = wsText.split('\n');
const lockLines = lockText.split('\n');
const wsEntries = overridesBlock(wsLines, 0, wsLines.length);
const lockEntries = overridesBlock(lockLines, ...lockRange(lockLines));

const errors = [];
const updates = [];
for (const [key, runtimeValue] of Object.entries(runtime)) {
  const ws = wsEntries.get(key);
  if (typeof runtimeValue !== 'string' || !ws || ws.value === runtimeValue) continue;
  if (!CARET.test(runtimeValue) || !CARET.test(ws.value)) {
    errors.push(`${key} override differs and is not in ^x.y.z form: ${WORKSPACE} ${ws.value}, ${RUNTIME} ${runtimeValue}`);
  } else if (compareCaret(runtimeValue, ws.value) < 0) {
    errors.push(`${key} override in ${WORKSPACE} (${ws.value}) is newer than in ${RUNTIME} (${runtimeValue})`);
  } else if (!lockEntries.has(key)) {
    errors.push(`${key} is missing from the overrides of ${LOCK}`);
  } else {
    updates.push({ key, from: ws.value, to: runtimeValue, ws, lock: lockEntries.get(key) });
  }
}

if (errors.length) {
  for (const message of errors) console.error(`error: ${message}`);
  process.exit(1);
}
if (!updates.length) {
  console.error(`unchanged: overrides shared by ${WORKSPACE} and ${RUNTIME}`);
  process.exit(0);
}

const replaceValue = (line, from, to) => line.slice(0, line.lastIndexOf(from)) + to + line.slice(line.lastIndexOf(from) + from.length);
for (const u of updates) {
  wsLines[u.ws.index] = replaceValue(wsLines[u.ws.index], u.from, u.to);
  lockLines[u.lock.index] = replaceValue(lockLines[u.lock.index], u.lock.value, u.to);
}
fs.writeFileSync(path.join(ROOT, WORKSPACE), wsLines.join('\n'));
fs.writeFileSync(path.join(ROOT, LOCK), lockLines.join('\n'));
for (const u of updates) {
  console.error(`updated: ${u.key} override in ${WORKSPACE} and ${LOCK}: ${u.from} -> ${u.to}`);
}
