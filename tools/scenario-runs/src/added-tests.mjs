// base と head の間で追加したシステム統合テストを、テストスイートごとに求める。
// CI の lanes の job でも実行できるよう、system-pickles.mjs と同じく、ルートの依存だけを使う素の .mjs にしている。

/* eslint-disable security/detect-non-literal-fs-filename -- 書き込むのは mkdtemp で作成した一時ディレクトリの下だけ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { git, scenarioKey, scenariosOf, show, systemIntegrationFiles, systemPickles, testSuites } from './system-pickles.mjs'

const ONLY = 'only-system-integration'
const SCENARIO_ID = /^@[A-Z_]+-[A-Z]+-[\dA-Z_]+-\d{3,}-\d{3,}$/
const VITEST_TAG = /^@module-tag system-integration$/m
const BATS_TAGS = /^# bats file_tags=(.*)$/m
const BATS_TEST = /^[\t ]*@test[\t ]+(\S.*)$/
// bats が、@test のほかにテストとして読み取る書き方
const BATS_OTHER_TEST = /^[\t ]*bats_test_function\b|#[\t ]*@test[\t ]*$/m

/**
after のうち、before に無いもの。before だけにある同じ名前のものは、移動か識別子の変更として、1 件ずつ除く
*/
export function addedOf(before, after) {
  const old = new Set(before.map(entry => entry.key))
  const current = new Set(after.map(entry => entry.key))
  const moved = new Map()
  for (const { key, name } of before) {
    if (!current.has(key)) moved.set(name, (moved.get(name) ?? 0) + 1)
  }
  return after.filter(({ key, name }) => {
    if (old.has(key)) return false
    const count = moved.get(name) ?? 0
    if (count > 0) moved.set(name, count - 1)
    return count === 0
  })
}

/**
.feature の、システム統合テストの Scenario。Scenario Outline の行は、1 つの Scenario にまとめる
*/
export function featureTests(feature, source) {
  const found = new Map()
  for (const { name, tags } of systemPickles(source, undefined, ONLY)) {
    const id = tags.find(tag => SCENARIO_ID.test(tag))
    const key = id ?? scenarioKey(feature, name)
    found.set(key, { key, id, feature, tags, names: [...(found.get(key)?.names ?? []), name] })
  }
  return Array.from(found.values(), entry => ({ ...entry, name: entry.names.join('\n') }))
}

function unquoted(name) {
  return name.replace(/^["']/, '').replace(/["']$/, '')
}

/**
bats のファイルの、システム統合テスト。システム統合テストのタグが無ければ空
*/
export function batsTests(file, source) {
  const tags = (BATS_TAGS.exec(source)?.[1] ?? '').split(',').map(tag => tag.trim())
  if (!tags.includes('system-integration')) return []
  if (BATS_OTHER_TEST.test(source)) throw new Error(`追加したテストを判定できません。システム統合テストは @test で記載します: ${file}`)
  return source.split('\n')
    .map(line => BATS_TEST.exec(line)?.[1])
    .filter(declared => declared?.includes('{'))
    .map(declared => unquoted(declared.slice(0, declared.lastIndexOf('{')).trim()))
    .map(name => ({ key: `${file}#${name}`, name, file, selector: `${file}#${name}` }))
}

function listVitest(directory) {
  const vitest = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
  // 静的な解析の一覧なので、テストのファイルと import 先を実行しない。タグの定義は、設定ファイルにだけある
  const run = spawnSync(process.execPath, [vitest, 'list', '--root', directory, '--json', '--strictTags=false'], { cwd: directory, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (run.status !== 0) throw new Error(`vitest list が失敗しました: ${run.stderr}${run.stdout}`)
  return JSON.parse(run.stdout)
}

/**
vitest のファイルの、システム統合テスト。sources は、リポのルートからのパスと本文の組。システム統合テストのタグが無いファイルは除く
*/
export function vitestTests(sources) {
  const files = new Map([...sources].filter(([, source]) => VITEST_TAG.test(source)))
  if (files.size === 0) return []
  const parent = realpathSync(tmpdir())
  const directory = mkdtempSync(path.join(parent, 'added-tests-'))
  try {
    for (const [file, source] of files) {
      const copy = path.join(directory, file)
      mkdirSync(path.dirname(copy), { recursive: true })
      writeFileSync(copy, source)
    }
    return listVitest(directory)
      .map(({ name, file, location: { line } }) => ({ name, file: path.relative(directory, file).split(path.sep).join('/'), line }))
      // 一覧には、名前が test で始まる関数の呼び出しも含まれる
      .filter(({ file, line }) => !/^\s*testFeature\(/.test(files.get(file).split('\n')[line - 1]))
      .map(({ name, file, line }) => ({ key: `${file}#${name}`, name, file, selector: `${file}:${String(line)}` }))
  }
  finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function sourcesAt(root, commit, files) {
  return new Map(files.map(file => [file, show(root, commit, file)]).filter(([, source]) => source !== undefined))
}

function testsIn(sources) {
  const entries = [...sources]
  return [
    ...entries.filter(([file]) => file.endsWith('.bats')).flatMap(([file, source]) => batsTests(file, source)),
    ...vitestTests(new Map(entries.filter(([file]) => /\.test\.[cm]?[jt]s$/.test(file)))),
  ]
}

function scenariosIn(sources) {
  return [...sources].flatMap(([feature, source]) => featureTests(feature, source))
}

function selectionOf(suite, scenarios, tests) {
  const executed = scenariosOf(suite)
  if (executed === undefined) {
    const files = systemIntegrationFiles(suite)
    return { scenarios: [], added: tests.filter(test => files.includes(test.file)).map(test => test.selector) }
  }
  const chosen = scenarios.filter(({ feature, tags }) => feature.startsWith(`${executed.directory}/`) && executed.isExecuted(tags))
  if (executed.isOutside) return { scenarios: chosen.flatMap(({ feature, names }) => names.map(name => scenarioKey(feature, name))), added: [], count: chosen.length }
  const unidentified = chosen.filter(({ id }) => id === undefined)
  if (unidentified.length > 0) throw new Error(`シナリオの識別子がありません: ${unidentified.map(({ key }) => key).join(', ')}`)
  return { scenarios: [], added: chosen.map(({ id }) => id) }
}

/**
base と head の間で追加したシステム統合テストを、<project>:<target> ごとに返す。base は、nx affected と同じく head との merge-base にする。
scenarios は、テスト環境につなぐ target が受け取る Scenario のキー。added は、ほかの target が受け取るテストの指定。count は、実行するテストの件数。
追加したテストが無いテストスイートは含めない
*/
export function addedTests(root, base, head, targets) {
  const from = git(root, ['merge-base', base, head]).trim()
  const changed = git(root, ['diff', '--name-only', '--no-renames', '-z', from, head]).split('\0').filter(Boolean)
  const features = changed.filter(file => file.endsWith('.feature'))
  const files = changed.filter(file => file.endsWith('.bats') || /\.test\.[cm]?[jt]s$/.test(file))
  const scenarios = addedOf(scenariosIn(sourcesAt(root, from, features)), scenariosIn(sourcesAt(root, head, features)))
  const tests = addedOf(testsIn(sourcesAt(root, from, files)), testsIn(sourcesAt(root, head, files)))
  return new Map(testSuites(root, targets)
    .map(suite => [suite.lane, selectionOf(suite, scenarios, tests)])
    .map(([lane, selection]) => [lane, { ...selection, count: selection.count ?? selection.added.length }])
    .filter(([, { count }]) => count > 0))
}
