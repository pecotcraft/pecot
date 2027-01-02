// 要件の識別子（<製品の表記か project の名前>-<適用する範囲>-<機能>-<番号>）の確認。
// 規約は .claude/rules/test-features.md の「要件の識別子」。製品の表記・project・適用する範囲の一覧は requirement-projects.json にある。

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const PROJECTS_FILE = ".githooks/src/requirement-projects.json";
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const { scopes, products, projects, libraries } = readJson("requirement-projects.json");
// project のディレクトリごとの、ファイル名と識別子の先頭。製品の表記が無い project では、nx の project の名前にする
const names = new Map([
  ...Object.entries(products).map(([directory, code]) => [directory, code.toLowerCase()]),
  ...projects.map((directory) => [directory, readJson(`../../${directory}/project.json`).name]),
]);

const MAIN = "refs/remotes/origin/main";
const FETCH_MAIN = "origin +refs/heads/main:refs/remotes/origin/main";
// 桁が足りない番号は、先頭を 0 で埋めて 3 桁にする
const NUMBER = String.raw`(?:\d{3}|[1-9]\d{3,})`;
const codeForm = (name) => name.toUpperCase().replaceAll("-", "_");
// 形の誤りも報告できるように、番号の桁と大文字・小文字を確認せずに、識別子として付与したタグを選ぶ
const ID_LIKE = new RegExp(String.raw`^@(?:(?:req|scenario|${[...names.values()].map(codeForm).join("|")})-.*|[a-z_]+-[a-z]+-\w+(?:-\d+){1,2})$`, "i");
const SCENARIO_LIKE = /^@(?:scenario-|(?!req-).+-\d+-\d+$)/i;

const MISPLACED = { requirement: "requirement id belongs on a Rule", scenario: "scenario id belongs on a Scenario" };

export const isId = (name) => ID_LIKE.test(name);

const isScenarioLike = (name) => SCENARIO_LIKE.test(name);

// root からの .feature のパスから決める、ファイル名と識別子の先頭
export const projectOf = (path) => {
  const directory = path.split("/features/")[0];
  if (names.has(directory)) return { name: names.get(directory) };
  if (directory.startsWith("libs/")) {
    const home = libraries[directory];
    return { problem: `libs/ must have no .feature; move it to ${home ? `${home}/features/` : "features/ of the product that uses the library"}` };
  }
  return { problem: `project '${directory}' is not in the list of requirement ids; add it to ${PROJECTS_FILE}` };
};

// ファイル名から、番号を除いた識別子を決める
const codeOf = (path, project) => {
  const found = new RegExp(`^${project}-([a-z0-9]+)-([a-z0-9]+(?:-[a-z0-9]+)*)$`).exec(basename(path, ".feature"));
  if (!found) return { problem: `.feature name must be ${project}-<scope>-<function>.feature` };
  const [, scope, name] = found;
  if (scopes.includes(scope.toUpperCase())) return { code: [project, scope, name].map(codeForm).join("-") };
  const known = scopes.map((each) => each.toLowerCase()).join(", ");
  return { problem: `.feature name has an unknown scope '${scope}'; use one of ${known}` };
};

// root からの .feature のパスから決める、機能の識別子。決められないファイルでは undefined
export const featureIdOf = (path) => {
  const { name } = projectOf(path);
  return name ? codeOf(path, name).code : undefined;
};

const isNumbered = (name, prefix) => name.startsWith(prefix) && new RegExp(`^${NUMBER}$`).test(name.slice(prefix.length));

// .feature の要件（Rule）とシナリオの識別子の、形と場所の誤りを報告する。
// targets は識別子が必要な要件とシナリオで、id は正しい形の識別子。id が無いものには、historyProblems が付与できる識別子を表示する
export const inspect = (feature, path, project) => {
  const { code, problem } = codeOf(path, project);
  if (!code) return { problems: [[1, problem]], targets: [] };
  const problems = [];
  const targets = [];
  const report = (tags, message) => problems.push(...tags.map((tag) => [tag.location.line, message]));
  const split = (tags) => {
    const ids = tags.filter((tag) => isId(tag.name));
    return { requirement: ids.filter((tag) => !isScenarioLike(tag.name)), scenario: ids.filter((tag) => isScenarioLike(tag.name)) };
  };
  const outside = (tags) => {
    const { requirement, scenario } = split(tags);
    report(requirement, MISPLACED.requirement);
    report(scenario, MISPLACED.scenario);
  };
  const addTarget = (kind, line, tags, prefix, parent) => {
    const valid = tags.filter((tag) => isNumbered(tag.name, prefix));
    report(tags.filter((tag) => !valid.includes(tag)), `${kind} id must be ${prefix}<number>`);
    const target = { kind, line, parent, id: valid[0]?.name, idLine: valid[0]?.location.line };
    // 形の誤りを報告したものには、付与できる識別子を表示しない
    if (target.id || tags.length === 0) targets.push(target);
    return target;
  };
  const visitScenario = ({ tags, examples, location }, rule) => {
    const ids = split(tags);
    report(ids.requirement, MISPLACED.requirement);
    for (const each of examples) outside(each.tags);
    if (ids.scenario.length > 1) problems.push([location.line, "scenario id must be 1 per Scenario"]);
    if (!rule) problems.push([location.line, "scenario must be under a Rule"]);
    else if (rule.id) addTarget("scenario", location.line, ids.scenario, `${rule.id}-`, rule);
    else if (targets.includes(rule) && ids.scenario.length === 0) targets.push({ kind: "scenario", line: location.line, parent: rule });
  };
  outside(feature.tags);
  for (const { rule, scenario } of feature.children) {
    if (scenario) visitScenario(scenario);
    if (!rule) continue;
    const ids = split(rule.tags);
    report(ids.scenario, MISPLACED.scenario);
    if (ids.requirement.length > 1) problems.push([rule.location.line, "requirement id must be 1 per Rule"]);
    const target = addTarget("requirement", rule.location.line, ids.requirement, `@${code}-`);
    for (const child of rule.children) if (child.scenario) visitScenario(child.scenario, target);
  }
  return { code, problems: [...problems, ...duplicates(targets)], targets };
};

// 要件の識別子の重複は、ほかの .feature とも比べる check-features.mjs が報告する
const duplicates = (targets) => {
  const scenarios = targets.filter(({ kind, id }) => kind === "scenario" && id);
  return scenarios.flatMap((target) => {
    const other = scenarios.find((each) => each !== target && each.id === target.id);
    return other ? [[target.line, `scenario id '${target.id}' is also used at line ${other.line}`]] : [];
  });
};

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

// git grep は、一致する行が無いと終了コード 1 で終了する
const grep = (root, ...args) => {
  try {
    return git(root, "grep", ...args);
  } catch (error) {
    if (error.status === 1) return "";
    throw error;
  }
};

// タグの行にある、code の識別子。git log -p の行は、先頭に + か - がある
const idsIn = (text, code) => {
  const id = new RegExp(`@${code}(?:-${NUMBER}){1,2}(?!\\S)`, "g");
  return new Set(text.split("\n").filter((line) => /^[-+]?\s*@/.test(line)).flatMap((line) => line.match(id) ?? []));
};

const hasCommit = (root, name) => {
  try {
    git(root, "rev-parse", "--verify", "--quiet", `${name}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

const isShallow = (root) => git(root, "rev-parse", "--is-shallow-repository").trim() === "true";

const unknownHistory = (command) => `cannot check the numbers deleted from main; run 'git fetch ${command}'`;

// main で削除済みの識別子と、識別子の無い要件とシナリオを、付与できる識別子と一緒に報告する。
// .feature は project の間で移動するので、main の .feature はファイル名で探す。main の履歴は、main に無い識別子があるときだけ読む。
// main を取得していないリポジトリでは、HEAD に無い識別子を、追加したものとして扱う
export const historyProblems = ({ code, targets }, path, root) => {
  if (targets.length === 0) return [];
  const hasMain = hasCommit(root, MAIN);
  const base = [MAIN, "HEAD"].find((name) => hasCommit(root, name));
  const file = `:(glob)**/features/**/${basename(path)}`;
  const current = base ? idsIn(grep(root, "-h", "-E", "^[[:space:]]*@", base, "--", file), code) : new Set();
  const added = targets.filter(({ id }) => !current.has(id));
  if (added.length === 0) return [];
  if (isShallow(root)) return [[added[0].line, unknownHistory(`--unshallow ${FETCH_MAIN}`)]];
  if (!hasMain) return [[added[0].line, unknownHistory(FETCH_MAIN)]];
  const patch = ["-p", "-U0", "--format=", "--no-renames", "--no-color", "--no-ext-diff"];
  const past = idsIn(git(root, "log", ...patch, MAIN, "--", file), code);
  const used = new Set([...past, ...current, ...targets.flatMap(({ id }) => id ?? [])]);
  const next = (prefix) => {
    const numbers = [...used].filter((id) => isNumbered(id, prefix)).map((id) => Number(id.slice(prefix.length)));
    const id = `${prefix}${String(Math.max(0, ...numbers) + 1).padStart(3, "0")}`;
    used.add(id);
    return id;
  };
  return added.flatMap((target) => {
    const { kind, line, id, idLine, parent } = target;
    if (id && !past.has(id)) return [];
    const suggested = next(parent ? `${parent.id ?? parent.suggested}-` : `@${code}-`);
    if (id) return [[idLine, `${kind} id '${id}' was deleted from main; use ${suggested}`]];
    target.suggested = suggested;
    return [[line, `${kind} has no id; add ${suggested}`]];
  });
};
