#!/usr/bin/env node
// 1 つのファイルにある 2 つ以上のツールの定義と、テストに記載したツールの件数を検出する。
// 決まりは .claude/rules/repo-root-layout.md の「project の中のディレクトリ」。

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import ts from "typescript";

const SOURCE = /^plugins\/([^/]+)\/cli\/src\/.*\.ts$/;
const TEST = /^plugins\/([^/]+)\/(?:.*\/)?(?:(?:tests|features)\/.*|[^/]*\.test\.ts)$/;
const PARSED = /\.(?:[cm]?ts|[cm]?js)$/;
const SCRIPT = /\.(?:bats|sh|bash|py)$/;
const FEATURE = /\.feature$/;

// name のほかに、ツールの定義だけにあるキーの組。ツールの入力の定義（name と kind など）と区別する
const DEFINITION_KEYS = [
  ["config", "handler"],
  ["input", "output"],
  ["order", "create"],
];

const TOOLS_NAME = /(?:^|[a-z_])(?:tools|tool_?names|tool_?cases)$/i;
const COUNT_NAME = /tools?_?(?:count|total)$/i;
const MATCHER = /^(?:toHaveLength|toBe|toEqual|toStrictEqual|toBe(?:Greater|Less)Than(?:OrEqual)?)$/;
const ASSERT_EQUAL = /^(?:not)?(?:deep)?(?:strict)?equal$/i;
const COMPARISON = /^(?:[=!]==?|[<>]=?)$/;
// 要素を数えられる値を返すメソッドだけにする。indexOf などの結果は件数ではない
const LIST_METHOD = /^(?:map|filter|slice|sort|toSorted|flatMap|keys|values|entries)$/;
const SCRIPT_COMPARISON =
  /(?:\w*tools?_?(?:count|total)|len\(\s*\w*tools\s*\)|\$\{#\w*tools\[[@*]\]\})["')}\s]*(?:(?:[=!]?==?|[<>]=?|-(?:eq|ne|ge|gt|le|lt))\s*|(?<=\s))["']?[1-9]\d*\b/gi;
const COUNT_TEXT =
  /(?<![\w.])(\d+)\s*(?:個|件|つ|種類)?\s*の?\s*ツール|ツール[がはをも]?\s*(\d+)\s*(?:個|件|つ|種類)|(?<![\w.])(\d+)\s+tools?\b/g;

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

const walk = (node, visit) => {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
};

const parse = (path, text) => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

const stringOf = (node) => (node && ts.isStringLiteralLike(node) ? node.text : undefined);

const lastName = (node) => {
  if (ts.isIdentifier(node)) return node.text;
  return ts.isPropertyAccessExpression(node) ? node.name.text : "";
};

function definedNames(node) {
  if (ts.isCallExpression(node)) {
    return /Tool$/.test(lastName(node.expression)) ? [stringOf(node.arguments[0])] : [];
  }
  if (!ts.isObjectLiteralExpression(node)) return [];
  const properties = new Map(node.properties.map((property) => [property.name?.getText(), property]));
  const value = (key) => stringOf(properties.get(key)?.initializer);
  const defines = DEFINITION_KEYS.some((keys) => keys.every((key) => properties.has(key)));
  return [value("toolName"), defines ? value("name") : undefined];
}

function toolNames(path) {
  const names = new Set();
  walk(parse(path, readFileSync(path, "utf8")), (node) => {
    // ツールの名前は `<対象>_<動詞>` の形にする。型の名前（string など）のオブジェクトを数えない
    for (const name of definedNames(node)) if (name?.includes("_")) names.add(name);
  });
  return [...names];
}

const isPositive = (node) => node !== undefined && ts.isNumericLiteral(node) && Number(node.text) >= 1;

// ツールの一覧か、その件数を表す式
function isToolCount(node) {
  if (node === undefined) return false;
  if (TOOLS_NAME.test(lastName(node)) || COUNT_NAME.test(lastName(node))) return true;
  if (ts.isPropertyAccessExpression(node)) return /^(?:length|size)$/.test(node.name.text) && isToolCount(node.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements.length === 1 && isToolCount(node.elements[0]);
  if (ts.isNewExpression(node)) return isToolCount(node.arguments?.[0]);
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    if (TOOLS_NAME.test(lastName(callee)) || COUNT_NAME.test(lastName(callee))) return true;
    if (!ts.isPropertyAccessExpression(callee) || !LIST_METHOD.test(callee.name.text)) return false;
    return isToolCount(callee.expression.getText() === "Object" ? node.arguments[0] : callee.expression);
  }
  const wraps = ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node) || ts.isSpreadElement(node)
    || ts.isAsExpression(node) || ts.isNonNullExpression(node);
  return wraps && isToolCount(node.expression);
}

const comparesPair = (left, right) =>
  (isPositive(right) && isToolCount(left)) || (isPositive(left) && isToolCount(right));

// expect(X).not.toBe(3) の X
function expected(node) {
  let current = node;
  while (ts.isPropertyAccessExpression(current)) current = current.expression;
  return ts.isCallExpression(current) && lastName(current.expression) === "expect" ? current.arguments[0] : undefined;
}

function comparesCount(node) {
  if (ts.isBinaryExpression(node)) {
    return COMPARISON.test(node.operatorToken.getText()) && comparesPair(node.left, node.right);
  }
  if (ts.isVariableDeclaration(node)) return isPositive(node.initializer) && COUNT_NAME.test(lastName(node.name));
  if (!ts.isCallExpression(node)) return false;
  const method = lastName(node.expression);
  if (ASSERT_EQUAL.test(method)) return comparesPair(node.arguments[0], node.arguments[1]);
  return MATCHER.test(method) && comparesPair(expected(node.expression), node.arguments[0]);
}

function comparisons(path, text) {
  const found = [];
  if (PARSED.test(path)) {
    const source = parse(path, text);
    walk(source, (node) => {
      if (!comparesCount(node)) return;
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      found.push({ line, text: node.getText().replaceAll(/\s+/g, " ") });
    });
  }
  if (SCRIPT.test(path)) {
    for (const [index, line] of text.split("\n").entries()) {
      for (const match of line.matchAll(SCRIPT_COMPARISON)) found.push({ line: index + 1, text: match[0] });
    }
  }
  return found;
}

function totals(text, total) {
  if (total === 0) return [];
  return text.split("\n").flatMap((line, index) =>
    [...line.matchAll(COUNT_TEXT)]
      .filter((match) => Number(match[1] ?? match[2] ?? match[3]) === total)
      .map((match) => ({ line: index + 1, text: match[0] })));
}

process.chdir(git("rev-parse", "--show-toplevel").trim());
const files = git("ls-files", "-z", "--", "plugins").split("\0").filter((path) => path !== "" && isFile(path));

const multiple = [];
const toolsOf = new Map();
for (const path of files) {
  const plugin = SOURCE.exec(path)?.[1];
  if (plugin === undefined || TEST.test(path)) continue;
  const names = toolNames(path);
  toolsOf.set(plugin, new Set([...(toolsOf.get(plugin) ?? []), ...names]));
  if (names.length > 1) multiple.push(`${path}: ${names.join(", ")}`);
}

const counts = [];
for (const path of files) {
  const plugin = TEST.exec(path)?.[1];
  if (plugin === undefined || ![PARSED, SCRIPT, FEATURE].some((pattern) => pattern.test(path))) continue;
  const text = readFileSync(path, "utf8");
  if (!/tool|ツール/i.test(text)) continue;
  const found = [...comparisons(path, text), ...totals(text, toolsOf.get(plugin)?.size ?? 0)];
  counts.push(...found.map((item) => `${path}:${item.line}: ${item.text}`));
}

const report = (title, items, advice) => {
  if (items.length === 0) return;
  console.error(`ERROR: ${title}`);
  for (const item of items) console.error(`  - ${item}`);
  console.error(`  ${advice}`);
};
report("1 つのファイルに定義できるツールは 1 つです", multiple, "ツールごとに、別のファイルで定義します。");
report("ツールの件数は、定義から計算してください", counts, "定義した配列の length と比べ、テストの名前やコメントからは件数を削除します。");
if (multiple.length + counts.length > 0) {
  console.error("\n決まりは .claude/rules/repo-root-layout.md の「project の中のディレクトリ」にあります。");
  process.exitCode = 1;
}
