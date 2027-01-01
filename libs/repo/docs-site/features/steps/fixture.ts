import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { parse, stringify } from 'yaml'
import { z } from 'zod'

import { REPO_ROOT, writeText } from './world.js'

const TARGETS = 'libs/repo/docs-site/targets.json'
// Rule の下に配置するシナリオのタグ。none は、シナリオの無い Rule にする
const SCENARIO_TAGS = { component: '@component', eval: '@system @eval', none: '' } as const
const STEPS = ['    Given 前提がある', '    When 操作する', '    Then 結果になる'].join('\n')

const settingSchema = z.object({ root: z.string().optional() }).loose()
const targetsSchema = z.object({ plugins: z.record(z.string(), settingSchema) })
const entrySchema = z.object({ id: z.string(), name: z.string() }).loose()
const generatedSchema = z.object({ entries: z.array(entrySchema) }).loose()
const authoredEntriesSchema = z.record(z.string(), z.unknown())
const authoredSchema = z.object({ entries: authoredEntriesSchema }).loose()

function readRepository(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8')
}

export interface RuleSpec {
  readonly tag?: string
  readonly rule: string
  readonly scenario?: keyof typeof SCENARIO_TAGS
}

// 1 つの Feature の .feature の本文。Rule ごとに、Scenario を 1 つまで置く
export function featureText(feature: string, rules: readonly RuleSpec[], header: readonly string[] = []): string {
  const lines = [`Feature: ${feature}`, ...header, '']
  for (const [index, { tag, rule, scenario = 'component' }] of rules.entries()) {
    if (tag !== undefined) lines.push(`  ${tag}`)
    lines.push(`  Rule: ${rule}`, '')
    if (scenario !== 'none') lines.push(`    ${SCENARIO_TAGS[scenario]}`, `    Scenario: シナリオ ${String(index + 1)}`, STEPS, '')
  }
  return lines.join('\n')
}

// リポの targets.json を写す。製品の名前と定義書の置き場所は、本物と同じになる
export function copyTargets(root: string): void {
  writeText(root, TARGETS, readRepository(TARGETS))
}

function interfaceBase(product: string): string {
  const targets = targetsSchema.parse(JSON.parse(readRepository(TARGETS)))
  return targets.plugins[product]?.root ?? `plugins/${product}`
}

// 製品の本物の定義書から、名前を挙げた項目だけを残して写す
export function copyInterface(root: string, product: string, names: readonly string[]): void {
  const base = path.join(interfaceBase(product), 'interface')
  const generatedFile = path.join(base, 'generated.json')
  const authoredFile = path.join(base, 'authored.yaml')
  const generated = generatedSchema.parse(JSON.parse(readRepository(generatedFile)))
  const entries = generated.entries.filter(entry => names.includes(entry.name))
  assert.equal(entries.length, names.length, `${product} の定義書に ${names.join('・')} が無い`)
  const ids = new Set(entries.map(entry => entry.id))
  const authored = authoredSchema.parse(parse(readRepository(authoredFile)))
  const pairs = Object.entries(authored.entries).filter(([id]) => ids.has(id))
  const kept = Object.fromEntries(pairs)
  writeText(root, generatedFile, `${JSON.stringify({ ...generated, entries }, undefined, 2)}\n`)
  writeText(root, authoredFile, stringify({ ...authored, entries: kept }))
}

// 定義書の振る舞いの項目。entry が undefined なら、製品の共通の項目
export interface Behavior {
  readonly product: string
  readonly entry?: string
  readonly id: string
}

const behaviorSchema = z.object({ id: z.string() }).loose()
const behaviorsSchema = z.array(behaviorSchema)
const behaviorEntrySchema = z.object({ behaviors: behaviorsSchema }).loose()
const behaviorFileSchema = z.object({ entries: z.record(z.string(), behaviorEntrySchema), common_behaviors: behaviorsSchema }).loose()

// 一時のリポの定義書に、振る舞いの項目を追加する。同じ ID の項目があれば追加しない
export function addBehavior(root: string, { product, entry, id }: Behavior): void {
  const file = path.join(interfaceBase(product), 'interface/authored.yaml')
  const text = readFileSync(path.join(root, file), 'utf8')
  const authored = behaviorFileSchema.parse(parse(text))
  const behaviors = entry === undefined ? authored.common_behaviors : authored.entries[entry]?.behaviors
  assert.ok(behaviors, `${product} の定義書に ${entry ?? ''} が無い`)
  if (behaviors.every(behavior => behavior.id !== id)) behaviors.push({ id, pattern: 'ubiquitous', statement: '常に、結果を返す' })
  writeText(root, file, stringify(authored))
}

export function copySkill(root: string, product: string, name: string): void {
  writeText(root, `plugins/${product}/skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: スキル\n---\n\n# ${name}\n`)
}

// 一時のリポを git で管理する。requirements は git ls-files で .feature を探す
export function trackAll(root: string): void {
  for (const arguments_ of [['init', '-q'], ['add', '-A']]) {
    const run = spawnSync('git', arguments_, { cwd: root, encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
  }
}

export function copyFile(root: string, from: string, to: string): void {
  const target = path.join(root, to)
  mkdirSync(path.dirname(target), { recursive: true })
  copyFileSync(path.join(REPO_ROOT, from), target)
}

// リポの project.json を写す。project の名前と tags は、本物と同じになる
export function copyProject(root: string, directory: string): void {
  copyFile(root, `${directory}/project.json`, `${directory}/project.json`)
}
