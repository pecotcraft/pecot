/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { HookWorld } from './world.ts'
import { createRepository, git, stage, useCommitHook, write } from './world.ts'

// check-features を通る Scenario の step。Given・When（doc string 付き）・Then を持つ
export const STEPS: readonly string[] = [
  '      Given 前提がある',
  '      When 利用者が次のコマンドを実行する',
  '        """',
  '        echo ok',
  '        """',
  '      Then 結果が出る',
]

export function ruleLines(tags: readonly string[], title: string, children: readonly string[]): string[] {
  return [...tags.map(tag => `  ${tag}`), `  Rule: ${title}`, '', ...children, '']
}

export interface RequirementExample {
  // 空文字なら、識別子の無い要件にする
  readonly tag: string
  // 要件の下のシナリオの識別子。空文字なら、識別子の無いシナリオにする
  readonly scenarios: readonly string[]
}

function scenarioBlocks(tags: readonly string[], title: string): string[] {
  return tags.flatMap((tag, index) => [
    `    @component-integration ${tag}`.trimEnd(),
    `    Scenario: ${title}の例 ${String(index + 1)}`,
    ...STEPS,
    '',
  ])
}

// 要件を並べた .feature の文。outside は、要件に属していないシナリオの識別子
export function featureText(requirements: readonly RequirementExample[], outside: readonly string[] = []): string {
  const rules = requirements.flatMap(({ tag, scenarios }, index) => {
    const title = `要件 ${String(index + 1)}`
    return ruleLines(tag === '' ? [] : [tag], title, scenarioBlocks(scenarios, title))
  })
  return `${['Feature: 試しの機能', '', ...scenarioBlocks(outside, '要件に属していないシナリオ'), ...rules].join('\n')}\n`
}

// 要件ごとに、番号が 001 のシナリオを 1 つ持つ
export function complete(...tags: readonly string[]): RequirementExample[] {
  return tags.map(tag => ({ tag, scenarios: [`${tag}-001`] }))
}

// ファイル名の先頭ごとの、.feature を配置するディレクトリ
const PROJECTS = new Map([
  ['ci', 'tools/ci'],
  ['pa', 'packages/pecot-actions'],
  ['pv', 'plugins/pecot-visual'],
  ['pw', 'plugins/pecot-workflow'],
  ['text-rules', 'libs/text-rules'],
])

// 名前に - のある project もあるので、ファイル名の先頭を一覧と比べて決める
function prefixOf(name: string): string | undefined {
  return PROJECTS.keys().find(prefix => name.startsWith(`${prefix}-`))
}

export function placeOf(name: string): string {
  const project = PROJECTS.get(prefixOf(name) ?? '')
  if (project === undefined) throw new Error(`${name} を配置する project が決まっていません`)
  return `${project}/features/${name}`
}

// ファイル名から決めた、番号を除いた識別子
export function codeOf(file: string): string {
  const name = path.basename(file, '.feature')
  const project = prefixOf(name) ?? name.split('-', 1)[0] ?? ''
  const [scope = '', ...names] = name.slice(project.length + 1).split('-')
  return `@${[project.replaceAll('-', '_'), scope, names.join('_')].join('-').toUpperCase()}`
}

// 001 から count までの番号の識別子
export function numbered(code: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${code}-${String(index + 1).padStart(3, '0')}`)
}

// 001 から count までの番号の要件に、more を続けた .feature の文
export function numberedFeature(file: string, count: number, more: readonly RequirementExample[] = []): string {
  const tags = numbered(codeOf(file), count)
  return featureText([...complete(...tags), ...more])
}

// main に .feature を commit する
export function commitToMain(world: HookWorld, file: string, content: string): void {
  world.subject = file
  if (world.repository === '') {
    createRepository(world, { [file]: content })
    return
  }
  git(world, ['switch', '-q', 'main'])
  write(world, file, content)
  git(world, ['commit', '-q', '-a', '-m', 'main'])
  git(world, ['update-ref', 'refs/remotes/origin/main', 'main'])
  git(world, ['switch', '-q', '-C', 'topic'])
}

// .feature をステージし、commit で check-features が、ステージしたファイルをすべて確認するようにする
export function stageFeature(world: HookWorld, file: string, content: string): void {
  stage(world, file, content)
  world.subject = file
  const files = git(world, ['diff', '--cached', '--name-only']).split('\n')
  useCommitHook(world, '.githooks/pre-commit/check-features.mjs', ...files)
}

export function linesOf(world: HookWorld): string[] {
  return readFileSync(path.join(world.repository, world.subject), 'utf8').split('\n')
}

export function lineOf(world: HookWorld, text: string): number {
  const index = linesOf(world).findIndex(line => line.trim().split(/\s+/u).includes(text))
  if (index === -1) throw new Error(`${world.subject} に ${text} の行がありません`)
  return index + 1
}

// check-features の出力は `error: <パス>:<行>: <文言> (see ...)`。パスは、リポジトリからの相対か絶対
function messages(world: HookWorld): string[] {
  const lines = world.output.replaceAll(`${world.repository}/`, '').split('\n')
  return lines.filter(line => line !== '').map(line => line.replace(/ \(see .*\)$/u, ''))
}

export function shownAtLines(world: HookWorld, lines: readonly number[], message: string): void {
  const all = new Set(messages(world))
  const missing = lines.map(line => `error: ${world.subject}:${String(line)}: ${message}`).filter(expected => !all.has(expected))
  assert.deepEqual(missing, [], world.output)
}

export function scenarioLineNumbers(world: HookWorld): number[] {
  return linesOf(world).flatMap((line, index) => /^\s*Scenario:/u.test(line) ? index + 1 : [])
}

export function ruleLineNumbers(world: HookWorld): number[] {
  return linesOf(world).flatMap((line, index) => /^\s*Rule:/u.test(line) ? index + 1 : [])
}
