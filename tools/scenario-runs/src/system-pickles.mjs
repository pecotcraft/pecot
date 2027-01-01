// テスト環境につなぐ target が実行する Scenario を、Cucumber.js の実行の単位（pickle）で読む。
// tsx の無い CI の lanes の job でも実行できるよう、ルートの依存だけを使う素の .mjs にしている。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { globSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import parseTags from '@cucumber/tag-expressions'

import { TEST_LEVEL_RANGES, testLevelRange, testLevelTags } from './cucumber/test-levels.mjs'

const SYSTEM_TAGS = new Set(['@system', '@system-integration'])
const HASH_COMMAND = 'node tools/scenario-runs/bin/system-pickles.mjs hash '
const NO_PICKLES = '[]'

const byCodeUnit = (a, b) => (a < b ? -1 : (a > b ? 1 : 0))

// id・astNodeIds・location は、行の移動と Rule: の文の変更でも変わるので比べない
function comparable(pickle) {
  return {
    name: pickle.name,
    language: pickle.language,
    tags: pickle.tags.map(tag => tag.name),
    steps: pickle.steps.map(step => ({
      type: step.type,
      text: step.text,
      docString: step.argument?.docString && { mediaType: step.argument.docString.mediaType, content: step.argument.docString.content },
      dataTable: step.argument?.dataTable?.rows.map(row => row.cells.map(cell => cell.value)),
    })),
  }
}

function parse(source) {
  const newId = IdGenerator.uuid()
  const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(source)
  return { document, compiled: compile(document, '', newId) }
}

function pickles(source) {
  return parse(source).compiled.map(pickle => comparable(pickle))
}

// Scenario の名前ごとの、Scenario を含む Rule の文。Rule の外の Scenario は空の文字列
function ruleNames(source) {
  const { document, compiled } = parse(source)
  const rules = new Map((document.feature?.children ?? [])
    .flatMap(({ rule }) => rule?.children.map(child => [child.scenario?.id, rule.name]) ?? []))
  return new Map(compiled.map(pickle => [pickle.name, rules.get(pickle.astNodeIds[0]) ?? '']))
}

function isInRange(tags, range) {
  return range === undefined || parseTags(testLevelTags(range)).evaluate(tags)
}

/**
.feature の本文から、target が実行する Scenario（@system か @system-integration で、@eval の無いもの）の pickle を返す。
tag があれば、そのタグのあるものだけにする。range があれば、その範囲のテストレベルのものだけにする
*/
export function systemPickles(source, tag, range) {
  return pickles(source)
    .filter(pickle => pickle.tags.some(name => SYSTEM_TAGS.has(name)) && !pickle.tags.includes('@eval') && (tag === undefined || pickle.tags.includes(tag)))
    .filter(pickle => isInRange(pickle.tags, range))
}

// 読めない .feature は、本文そのものを比べる値にする。構文の誤りの修正を、変更として扱う
function fingerprint(source, tag, range) {
  if (source === undefined) return NO_PICKLES
  try {
    return JSON.stringify(systemPickles(source, tag, range))
  }
  catch {
    return JSON.stringify({ unparsed: source })
  }
}

/**
2 つの本文の間で、target が実行する Scenario が変わったか。undefined は、ファイルが無いことを表す
*/
export function haveScenariosChanged(before, after, tag, range) {
  return fingerprint(before, tag, range) !== fingerprint(after, tag, range)
}

function featureFiles(directory) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- project.json に書いたパス
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.feature'))
    .map(entry => path.join(entry.parentPath, entry.name).split(path.sep).join('/'))
    .toSorted(byCodeUnit)
}

/**
ディレクトリの下の .feature の、target が実行する Scenario の pickle の SHA-256
*/
export function hashOf(directory, tag, range = testLevelRange()) {
  const hash = createHash('sha256')
  for (const file of featureFiles(directory)) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
    const pickles = fingerprint(readFileSync(file, 'utf8'), tag, range)
    if (pickles !== NO_PICKLES) hash.update(`${path.posix.relative(directory, file)}\n${pickles}\n`)
  }
  return hash.digest('hex')
}

function git(root, arguments_) {
  const run = spawnSync('git', arguments_, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (run.status !== 0) throw new Error(`git ${arguments_.join(' ')} が失敗しました: ${run.stderr}`)
  return run.stdout
}

// commit に無いファイルは undefined
function show(root, commit, file) {
  const run = spawnSync('git', ['show', `${commit}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return run.status === 0 ? run.stdout : undefined
}

/**
リポのルート
*/
export function repositoryRoot(cwd) {
  return git(cwd, ['rev-parse', '--show-toplevel']).trim()
}

// 名前が同じ Scenario（Scenario Outline の行）は、1 つにまとめて比べる
function byName(source, tag, range) {
  const found = new Map()
  for (const pickle of systemPickles(source, tag, range)) found.set(pickle.name, [...(found.get(pickle.name) ?? []), pickle])
  return found
}

/**
2 つの本文の間で、中身が変わったか、新しく加わった Scenario の名前。読めない本文のときは undefined を返し、呼び出し側が全件の実行にする
*/
export function changedScenarioNames(before, after, tag, range) {
  if (after === undefined) return []
  try {
    const old = before === undefined ? new Map() : byName(before, tag, range)
    return [...byName(after, tag, range)]
      .filter(([name, pickles]) => JSON.stringify(old.get(name)) !== JSON.stringify(pickles))
      .map(([name]) => name)
      .toSorted(byCodeUnit)
  }
  catch {
    return haveScenariosChanged(before, after, tag, range) ? undefined : []
  }
}

/**
Scenario を表すキー。Allure の結果の fullName の、project の名前の後ろと同じ形にする
*/
export function scenarioKey(feature, name) {
  return `${feature}#${name}`
}

/**
base と head の間で変わった、target が実行する Scenario のキー。base は、nx affected と同じく head との merge-base にする。
読めない .feature があるときは undefined を返す
*/
export function changedScenarios(root, base, head, { directory, tag }, range = testLevelRange()) {
  const from = git(root, ['merge-base', base, head]).trim()
  const files = git(root, ['diff', '--name-only', '--no-renames', '-z', from, head, '--', directory])
    .split('\0')
    .filter(file => file.endsWith('.feature'))
    .toSorted(byCodeUnit)
  const keys = []
  for (const file of files) {
    const names = changedScenarioNames(show(root, from, file), show(root, head, file), tag, range)
    if (names === undefined) return
    keys.push(...names.map(name => scenarioKey(file, name)))
  }
  return keys
}

/**
ディレクトリの下の .feature の、target が実行する Scenario のキーと、その Scenario の Rule の文
*/
export function scenarioRules(root, { directory, tag }) {
  return Object.fromEntries(featureFiles(path.join(root, directory)).flatMap((file) => {
    const feature = path.relative(root, file).split(path.sep).join('/')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
    const source = readFileSync(file, 'utf8')
    const rules = ruleNames(source)
    return Array.from(byName(source, tag).keys(), name => [scenarioKey(feature, name), rules.get(name)])
  }))
}

const readProject = (root, file) => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- git が追跡している project.json
  return JSON.parse(readFileSync(path.join(root, file), 'utf8'))
}

// テスト環境につなぐ target は、runtime の入力に features のディレクトリとタグを書く
function outsideFeatures(config) {
  const commands = (config.inputs ?? []).map(input => input?.runtime).filter(runtime => typeof runtime === 'string')
  const [directory, tag] = commands.find(runtime => runtime.startsWith(HASH_COMMAND))?.slice(HASH_COMMAND.length).split(' ') ?? []
  return directory === undefined ? undefined : { directory, tag }
}

/**
project.json の target が runtime の入力に書いた features のディレクトリとタグを、<project>:<target> ごとに返す
*/
export function laneFeatures(root, targets) {
  const lanes = new Map()
  const files = git(root, ['ls-files', '-z', '--', 'plugins/*/project.json', 'libs/*/project.json', 'tools/*/project.json']).split('\0').filter(Boolean)
  for (const file of files) {
    const project = readProject(root, file)
    const outside = Object.entries(project.targets ?? {}).filter(([target]) => targets.includes(target))
    for (const [target, config] of outside) {
      const features = outsideFeatures(config)
      if (features !== undefined) lanes.set(`${project.name}:${target}`, features)
    }
  }
  return lanes
}

// 開発ツールの project は、tools/features/ の .feature のうち、実行するものを inputs に書く
const SHARED_FEATURES = /^\{workspaceRoot\}\/(tools\/features\/.+\.feature)$/

function sharedFeatureFiles(root, config) {
  const patterns = (config.inputs ?? []).flatMap(input => (typeof input === 'string' ? SHARED_FEATURES.exec(input)?.[1] : undefined) ?? [])
  return patterns.length === 0 ? [] : globSync(patterns, { cwd: root }).map(file => path.join(root, file))
}

// target が Cucumber.js で実行する Scenario のタグ。読めない .feature があれば undefined
function scenarioTags(findFiles, isExecuted) {
  try {
    return findFiles()
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
      .flatMap(file => pickles(readFileSync(file, 'utf8')).map(pickle => pickle.tags))
      .filter(tags => !tags.includes('@eval') && isExecuted(tags))
  }
  catch {
    return
  }
}

const TAGS_OPTION = /--tags '([^']+)'/

function executedTags(root, projectRoot, target, config) {
  const outside = outsideFeatures(config)
  if (outside !== undefined) {
    return scenarioTags(() => featureFiles(path.join(root, outside.directory)), tags => tags.some(name => SYSTEM_TAGS.has(name)) && (outside.tag === undefined || tags.includes(outside.tag)))
  }
  const expression = parseTags(TAGS_OPTION.exec(config.options?.command ?? '')?.[1] ?? '')
  return scenarioTags(() => [...featureFiles(path.join(root, projectRoot, 'features')), ...sharedFeatureFiles(root, config)], tags => expression.evaluate(tags))
}

function rangesOf(root, projectRoot, target, config) {
  if (!target.startsWith('test-features')) {
    return TEST_LEVEL_RANGES.filter(range => range !== 'only-system-integration' || (config.metadata?.systemIntegrationTests ?? []).length > 0)
  }
  const executed = executedTags(root, projectRoot, target, config)
  return executed === undefined ? TEST_LEVEL_RANGES : TEST_LEVEL_RANGES.filter(range => executed.some(tags => isInRange(tags, range)))
}

/**
テストスイートごとに、実行するテストがある、テストレベルの範囲を返す。読めない .feature があるテストスイートは、すべての範囲にする
*/
export function suiteRanges(root, targets) {
  const files = git(root, ['ls-files', '-z', '--', '.githooks/project.json', 'libs/*/project.json', 'tools/*/project.json', 'plugins/*/project.json']).split('\0').filter(Boolean)
  return new Map(files.flatMap((file) => {
    const project = readProject(root, file)
    return Object.entries(project.targets ?? {})
      .filter(([target]) => targets.includes(target))
      .map(([target, config]) => [`${project.name}:${target}`, rangesOf(root, path.posix.dirname(file), target, config)])
  }))
}
