// テスト環境につなぐ target が実行する Scenario を、Cucumber.js の実行の単位（pickle）で読む。
// tsx の無い CI の lanes の job でも実行できるよう、ルートの依存だけを使う素の .mjs にしている。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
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

function pickles(source) {
  const newId = IdGenerator.uuid()
  const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(source)
  return compile(document, '', newId).map(pickle => comparable(pickle))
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

/**
git を実行し、標準出力を返す
*/
export function git(root, arguments_) {
  const run = spawnSync('git', arguments_, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (run.status !== 0) throw new Error(`git ${arguments_.join(' ')} が失敗しました: ${run.stderr}`)
  return run.stdout
}

/**
commit にあるファイルの本文。commit に無いファイルは undefined
*/
export function show(root, commit, file) {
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
ディレクトリの下の .feature の、target が実行する Scenario のキー
*/
export function scenarioKeys(root, { directory, tag }) {
  return featureFiles(path.join(root, directory)).flatMap((file) => {
    const feature = path.relative(root, file).split(path.sep).join('/')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
    return Array.from(byName(readFileSync(file, 'utf8'), tag).keys(), name => scenarioKey(feature, name))
  })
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
  const files = git(root, ['ls-files', '-z', '--', 'plugins/*/project.json', 'libs/*/project.json', 'packages/*/project.json', 'tools/*/project.json']).split('\0').filter(Boolean)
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

// target が Cucumber.js で実行する Scenario のタグ。読めない .feature があれば undefined
function scenarioTags(root, { directory, isExecuted }) {
  try {
    return featureFiles(path.join(root, directory))
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
      .flatMap(file => pickles(readFileSync(file, 'utf8')).map(pickle => pickle.tags))
      .filter(tags => !tags.includes('@eval') && isExecuted(tags))
  }
  catch {
    return
  }
}

const TAGS_OPTION = /--tags '([^']+)'/

/**
target が Scenario を実行する .feature のディレクトリと、実行する Scenario のタグの判定。Scenario を実行しない target では undefined。
isOutside は、テスト環境につなぐ target かを表す
*/
export function scenariosOf({ projectRoot, target, config }) {
  if (!target.startsWith('test-features')) return
  const outside = outsideFeatures(config)
  if (outside !== undefined) {
    const isExecuted = tags => tags.some(name => SYSTEM_TAGS.has(name)) && (outside.tag === undefined || tags.includes(outside.tag))
    return { directory: outside.directory, isExecuted, isOutside: true }
  }
  const expression = parseTags(TAGS_OPTION.exec(config.options?.command ?? '')?.[1] ?? '')
  return { directory: path.posix.join(projectRoot, 'features'), isExecuted: tags => expression.evaluate(tags), isOutside: false }
}

/**
target が宣言した、システム統合テストのファイル（.feature を除く）
*/
export function systemIntegrationFiles({ config }) {
  return config.metadata?.systemIntegrationTests ?? []
}

function rangesOf(root, suite) {
  const scenarios = scenariosOf(suite)
  if (scenarios === undefined) {
    return TEST_LEVEL_RANGES.filter(range => range !== 'only-system-integration' || systemIntegrationFiles(suite).length > 0)
  }
  const executed = scenarioTags(root, scenarios)
  return executed === undefined ? TEST_LEVEL_RANGES : TEST_LEVEL_RANGES.filter(range => executed.some(tags => isInRange(tags, range)))
}

/**
targets のどれかの target を持つ、リポのすべてのテストスイート
*/
export function testSuites(root, targets) {
  const files = git(root, ['ls-files', '-z', '--', '.claude/skills/project.json', '.githooks/project.json', 'libs/*/project.json', 'packages/*/project.json', 'tools/*/project.json', 'plugins/*/project.json']).split('\0').filter(Boolean)
  return files.flatMap((file) => {
    const project = readProject(root, file)
    return Object.entries(project.targets ?? {})
      .filter(([target]) => targets.includes(target))
      .map(([target, config]) => ({ lane: `${project.name}:${target}`, projectRoot: path.posix.dirname(file), target, config }))
  })
}

/**
テストスイートごとに、実行するテストがある、テストレベルの範囲を返す。読めない .feature があるテストスイートは、すべての範囲にする
*/
export function suiteRanges(root, targets) {
  return new Map(testSuites(root, targets).map(suite => [suite.lane, rangesOf(root, suite)]))
}
