// テスト環境につなぐ target が実行する Scenario を、Cucumber.js の実行の単位（pickle）で読む。
// tsx の無い CI の lanes の job でも実行できるよう、ルートの依存だけを使う素の .mjs にしている。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'

const SYSTEM_TAGS = new Set(['@system', '@system-integration'])
const HASH_COMMAND = /^node libs\/scenario-runs\/bin\/system-pickles\.mjs hash (\S+)$/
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
.feature の本文から、target が実行する Scenario（@system か @system-integration で、@eval の無いもの）の pickle を返す
*/
export function systemPickles(source) {
  const newId = IdGenerator.uuid()
  const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(source)
  return compile(document, '', newId)
    .map(pickle => comparable(pickle))
    .filter(pickle => pickle.tags.some(tag => SYSTEM_TAGS.has(tag)) && !pickle.tags.includes('@eval'))
}

// 読めない .feature は、本文そのものを比べる値にする。構文の誤りの修正を、変更として扱う
function fingerprint(source) {
  if (source === undefined) return NO_PICKLES
  try {
    return JSON.stringify(systemPickles(source))
  }
  catch {
    return JSON.stringify({ unparsed: source })
  }
}

/**
2 つの本文の間で、target が実行する Scenario が変わったか。undefined は、ファイルが無いことを表す
*/
export function haveScenariosChanged(before, after) {
  return fingerprint(before) !== fingerprint(after)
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
export function hashOf(directory) {
  const hash = createHash('sha256')
  for (const file of featureFiles(directory)) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上で一覧にした .feature
    const pickles = fingerprint(readFileSync(file, 'utf8'))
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

/**
base と head の間で、target が実行する Scenario が変わった .feature。base は、nx affected と同じく head との merge-base にする
*/
export function changedFeatures(root, base, head, directory) {
  const from = git(root, ['merge-base', base, head]).trim()
  return git(root, ['diff', '--name-only', '--no-renames', '-z', from, head, '--', directory])
    .split('\0')
    .filter(file => file.endsWith('.feature'))
    .filter(file => haveScenariosChanged(show(root, from, file), show(root, head, file)))
    .toSorted(byCodeUnit)
}

/**
project.json の target が runtime の入力に書いた features のディレクトリを、<project>:<target> ごとに返す
*/
export function laneDirectories(root, targets) {
  const lanes = new Map()
  const files = git(root, ['ls-files', '-z', '--', 'plugins/*/project.json', 'libs/*/project.json']).split('\0').filter(Boolean)
  for (const file of files) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- git が追跡している project.json
    const project = JSON.parse(readFileSync(path.join(root, file), 'utf8'))
    const outside = Object.entries(project.targets ?? {}).filter(([target]) => targets.includes(target))
    for (const [target, config] of outside) {
      const commands = (config.inputs ?? []).map(input => input?.runtime).filter(runtime => typeof runtime === 'string')
      const directory = commands.map(runtime => HASH_COMMAND.exec(runtime)?.[1]).find(found => found !== undefined)
      if (directory !== undefined) lanes.set(`${project.name}:${target}`, directory)
    }
  }
  return lanes
}
