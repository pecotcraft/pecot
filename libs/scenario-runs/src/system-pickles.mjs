// テスト環境につなぐ target が実行する Scenario を、Cucumber.js の実行の単位（pickle）で読む。
// tsx の無い CI の lanes の job でも実行できるよう、ルートの依存だけを使う素の .mjs にしている。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'

const SYSTEM_TAGS = new Set(['@system', '@system-integration'])
const HASH_COMMAND = 'node libs/scenario-runs/bin/system-pickles.mjs hash '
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

/**
.feature の本文から、target が実行する Scenario（@system か @system-integration で、@eval の無いもの）の pickle を返す。tag があれば、そのタグのあるものだけにする
*/
export function systemPickles(source, tag) {
  const newId = IdGenerator.uuid()
  const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(source)
  return compile(document, '', newId)
    .map(pickle => comparable(pickle))
    .filter(pickle => pickle.tags.some(tag => SYSTEM_TAGS.has(tag)) && !pickle.tags.includes('@eval') && (tag === undefined || pickle.tags.includes(tag)))
}

// 読めない .feature は、本文そのものを比べる値にする。構文の誤りの修正を、変更として扱う
function fingerprint(source, tag) {
  if (source === undefined) return NO_PICKLES
  try {
    return JSON.stringify(systemPickles(source, tag))
  }
  catch {
    return JSON.stringify({ unparsed: source })
  }
}

/**
2 つの本文の間で、target が実行する Scenario が変わったか。undefined は、ファイルが無いことを表す
*/
export function haveScenariosChanged(before, after, tag) {
  return fingerprint(before, tag) !== fingerprint(after, tag)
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
export function hashOf(directory, tag) {
  const hash = createHash('sha256')
  for (const file of featureFiles(directory)) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
    const pickles = fingerprint(readFileSync(file, 'utf8'), tag)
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
function byName(source, tag) {
  const found = new Map()
  for (const pickle of systemPickles(source, tag)) found.set(pickle.name, [...(found.get(pickle.name) ?? []), pickle])
  return found
}

/**
2 つの本文の間で、中身が変わったか、新しく加わった Scenario の名前。読めない本文のときは undefined を返し、呼び出し側が全件の実行にする
*/
export function changedScenarioNames(before, after, tag) {
  if (after === undefined) return []
  try {
    const old = before === undefined ? new Map() : byName(before, tag)
    return [...byName(after, tag)]
      .filter(([name, pickles]) => JSON.stringify(old.get(name)) !== JSON.stringify(pickles))
      .map(([name]) => name)
      .toSorted(byCodeUnit)
  }
  catch {
    return haveScenariosChanged(before, after, tag) ? undefined : []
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
export function changedScenarios(root, base, head, { directory, tag }) {
  const from = git(root, ['merge-base', base, head]).trim()
  const files = git(root, ['diff', '--name-only', '--no-renames', '-z', from, head, '--', directory])
    .split('\0')
    .filter(file => file.endsWith('.feature'))
    .toSorted(byCodeUnit)
  const keys = []
  for (const file of files) {
    const names = changedScenarioNames(show(root, from, file), show(root, head, file), tag)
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
  }).toSorted(byCodeUnit)
}

/**
project.json の target が runtime の入力に書いた features のディレクトリとタグを、<project>:<target> ごとに返す
*/
export function laneFeatures(root, targets) {
  const lanes = new Map()
  const files = git(root, ['ls-files', '-z', '--', 'plugins/*/project.json', 'libs/*/project.json']).split('\0').filter(Boolean)
  for (const file of files) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- git が追跡している project.json
    const project = JSON.parse(readFileSync(path.join(root, file), 'utf8'))
    const outside = Object.entries(project.targets ?? {}).filter(([target]) => targets.includes(target))
    for (const [target, config] of outside) {
      const commands = (config.inputs ?? []).map(input => input?.runtime).filter(runtime => typeof runtime === 'string')
      const [directory, tag] = commands.find(runtime => runtime.startsWith(HASH_COMMAND))?.slice(HASH_COMMAND.length).split(' ') ?? []
      if (directory !== undefined) lanes.set(`${project.name}:${target}`, { directory, tag })
    }
  }
  return lanes
}
