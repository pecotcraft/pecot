/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは hooks 配下のみ */
// hooks-config.json.sample とスクリプト実体の、設定キーの突合の静的な確認。
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { compareStrings, isRecord } from '../parity/baseline.js'
import { hooksDirectory } from './_helpers/paths.js'
import { comparePathParts, jsonDumps, parseJson, splitLines } from './_helpers/text.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

// 意図的に sample の値をスクリプトの既定から離すキー。足すときは離す理由をコメントで残す。
const ALLOWED_VALUE_DIVERGENCE: ReadonlySet<string> = new Set()

// `pecot_hook_enabled "<key>" <default>` の実呼び出し。キーの文字種は制限しない。
// 既定の値は省略を許し、省略は別のケースで落とす。必須にすると、呼び出しごとキーが脱落してすり抜ける。
// eslint-disable-next-line security/detect-unsafe-regex -- 入力は hooks の 1 行。量指定子は固定の区切りで終わり、バックトラックは増えない
const HOOK_ENABLED = /pecot_hook_enabled\s+(?<quote>["'])(?<key>[^"']+)\k<quote>(?:\s+(?<default>true|false)\b)?/gu

interface GateCall {
  readonly key: string
  readonly default: string | undefined
  readonly location: string
}

// hooks/ 直下のエントリも含めた、tests 以外のシェルスクリプト。
function gateScriptPaths(directory: string): string[] {
  return globSync('**/*.sh', { cwd: directory })
    .filter(relative => !relative.split('/').includes('tests'))
    .toSorted(comparePathParts)
}

// 行末のコメントを落とす。pecot_hook_enabled の呼び出し行の引用符の中に # を含む例は無い。
function stripComment(line: string): string {
  return line.split('#', 1)[0] ?? ''
}

function readLines(directory: string, relative: string): string[] {
  return splitLines(readFileSync(path.join(directory, relative), 'utf8'))
}

function hookEnabledCalls(directory: string): GateCall[] {
  const calls: GateCall[] = []
  for (const relative of gateScriptPaths(directory)) {
    for (const [offset, line] of readLines(directory, relative).entries()) {
      for (const match of stripComment(line).matchAll(HOOK_ENABLED)) {
        calls.push({ key: match.groups?.['key'] ?? '', default: match.groups?.['default'], location: `${relative}:${String(offset + 1)}` })
      }
    }
  }
  return calls
}

// スクリプト実体が gate しているキーの集合。
function scriptKeys(directory: string): Set<string> {
  return new Set(hookEnabledCalls(directory).map(call => call.key).filter(key => !key.startsWith('$')))
}

// キーから既定の値への写像。同じキーが異なる既定の値で呼ばれていたら落とす。
function scriptDefaults(directory: string): Map<string, string> {
  const found = new Map<string, { value: string, location: string }[]>()
  const add = (key: string, value: string, location: string): void => {
    found.set(key, [...found.get(key) ?? [], { value, location }])
  }
  for (const call of hookEnabledCalls(directory)) {
    if (call.key.startsWith('$') || call.default === undefined) continue
    add(call.key, call.default, call.location)
  }

  const defaults = new Map<string, string>()
  for (const [key, occurrences] of found) {
    const values = new Set(occurrences.map(occurrence => occurrence.value))
    expect(values.size, `キー \`${key}\` が複数の異なる既定の値で呼ばれています: ${JSON.stringify(occurrences)}`).toBe(1)
    defaults.set(key, occurrences[0]?.value ?? '')
  }
  return defaults
}

// sample を読む。重複キーは後勝ちで消えるので、先に弾く。sample は値が真偽値だけの平らなオブジェクト。
function sampleConfig(directory: string): Map<string, unknown> {
  const raw = readFileSync(path.join(directory, 'hooks-config.json.sample'), 'utf8')
  const seen = new Set<string>()
  for (const match of raw.matchAll(/"(?<key>(?:[^"\\]|\\.)*)"\s*:/gu)) {
    const key = match.groups?.['key'] ?? ''
    expect(seen.has(key), `sample にキー \`${key}\` が重複しています`).toBe(false)
    seen.add(key)
  }
  const parsed = parseJson(raw)
  if (!isRecord(parsed)) throw new TypeError('sample がオブジェクトではありません')
  return new Map(Object.entries(parsed))
}

function difference(left: ReadonlySet<string>, right: ReadonlySet<string>): string[] {
  return [...left].filter(item => !right.has(item)).toSorted(compareStrings)
}

describe('hooks の設定キー', () => {
  it('すべての pecot_hook_enabled の呼び出しが、既定の値を明示している', async () => {
    await explains('hooks のシェルスクリプトが呼ぶ `pecot_hook_enabled` の、既定の値のテストです。すべての呼び出しが、既定の値（`true` か `false`）を省略せずに指定していることを確認します。')
    const directory = givenStepSync('hooks のディレクトリがある', () => hooksDirectory)
    const calls = whenStepSync('pecot_hook_enabled の呼び出しを集める', () => hookEnabledCalls(directory))
    thenStepSync('既定の値を省略した呼び出しが無い', () => {
      const missing = calls.filter(call => call.default === undefined)
      expect(missing.map(call => `${call.location} キー \`${call.key}\``), '既定の値（true / false）を明示していない pecot_hook_enabled の呼び出しがあります').toEqual([])
    })
  })

  it('sample のキーは、スクリプトが gate するキーと双方向に一致する', async () => {
    await explains('hooks の設定ファイルの見本（`hooks-config.json.sample`）と、スクリプトが参照する設定キーのテストです。見本に存在するキーの集合と、スクリプトで `pecot_hook_enabled` に渡すキーの集合は、過不足なく一致することを確認します。')
    const directory = givenStepSync('hooks のディレクトリがある', () => hooksDirectory)
    const sample = whenStepSync('sample のキーを読む', () => new Set(sampleConfig(directory).keys()))
    const scripts = whenStepSync('スクリプトのキーを集める', () => scriptKeys(directory))
    thenStepSync('sample とスクリプトのキーが過不足なく一致する', () => {
      expect(difference(scripts, sample), 'スクリプトに存在するが sample に無いキー（sample への追記抜け）').toEqual([])
      expect(difference(sample, scripts), 'sample に存在するがスクリプトから呼ばれていないキー（削除抜け）').toEqual([])
    })
  })

  it('sample の値は、スクリプトの既定の値と一致する', async () => {
    await explains('設定ファイルの見本の値と、スクリプトの既定の値のテストです。`hooks-config.json.sample` の各キーの値が、スクリプトが指定する既定の値と一致することを確認します。')
    const directory = givenStepSync('hooks のディレクトリがある', () => hooksDirectory)
    const defaults = whenStepSync('スクリプトの既定の値を集める', () => scriptDefaults(directory))
    const sample = whenStepSync('sample の値を読む', () => sampleConfig(directory))
    thenStepSync('sample の値がスクリプトの既定の値と一致する', () => {
      const mismatches = [...sample]
        .filter(([key, value]) => defaults.has(key) && !ALLOWED_VALUE_DIVERGENCE.has(key) && jsonDumps(value) !== defaults.get(key))
        .map(([key, value]) => [key, value, defaults.get(key)])
      expect(mismatches, 'sample の値がスクリプトの既定と不一致です（キー、sample、スクリプト）').toEqual([])
    })
  })
})
