import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { parse, stringify } from 'yaml'
import { z } from 'zod'

import { REPO_ROOT, writeText } from './world.js'

const TARGETS = 'libs/interface-spec/targets.json'
const STEPS = ['    Given 前提がある', '    When 操作する', '      """', '      入力', '      """', '    Then 結果になる'].join('\n')

const targetsSchema = z.object({ plugins: z.record(z.string(), z.object({ root: z.string().optional() }).loose()) })
const generatedSchema = z.object({ entries: z.array(z.object({ id: z.string(), name: z.string() }).loose()) }).loose()
const authoredSchema = z.object({ entries: z.record(z.string(), z.unknown()) }).loose()

export interface RuleSpec {
  readonly tag?: string
  readonly rule: string
}

// 1 つの Feature の .feature の本文。Rule ごとに Scenario を 1 つ置く
export function featureText(feature: string, rules: readonly RuleSpec[], header: readonly string[] = []): string {
  const lines = [`Feature: ${feature}`, ...header, '']
  for (const [index, { tag, rule }] of rules.entries()) {
    if (tag !== undefined) lines.push(`  ${tag}`)
    lines.push(`  Rule: ${rule}`, '', '    @component', `    Scenario: シナリオ ${String(index + 1)}`, STEPS, '')
  }
  return lines.join('\n')
}

// リポの targets.json を写す。製品の名前と定義書の置き場所は、本物と同じになる
export function copyTargets(root: string): void {
  writeText(root, TARGETS, readFileSync(path.join(REPO_ROOT, TARGETS), 'utf8'))
}

function interfaceBase(product: string): string {
  const targets = targetsSchema.parse(JSON.parse(readFileSync(path.join(REPO_ROOT, TARGETS), 'utf8')))
  return targets.plugins[product]?.root ?? `plugins/${product}`
}

// 製品の本物の定義書から、名前を挙げた項目だけを残して写す
export function copyInterface(root: string, product: string, names: readonly string[]): void {
  const base = path.join(interfaceBase(product), 'interface')
  const generated = generatedSchema.parse(JSON.parse(readFileSync(path.join(REPO_ROOT, base, 'generated.json'), 'utf8')))
  const entries = generated.entries.filter(entry => names.includes(entry.name))
  assert.equal(entries.length, names.length, `${product} の定義書に ${names.join('・')} が無い`)
  const ids = new Set(entries.map(entry => entry.id))
  const authored = authoredSchema.parse(parse(readFileSync(path.join(REPO_ROOT, base, 'authored.yaml'), 'utf8')))
  const kept = Object.fromEntries(Object.entries(authored.entries).filter(([id]) => ids.has(id)))
  writeText(root, path.join(base, 'generated.json'), `${JSON.stringify({ ...generated, entries }, undefined, 2)}\n`)
  writeText(root, path.join(base, 'authored.yaml'), stringify({ ...authored, entries: kept }))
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
