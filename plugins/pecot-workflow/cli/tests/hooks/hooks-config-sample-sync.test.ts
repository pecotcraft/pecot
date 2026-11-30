/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは hooks 配下のみ */
// hooks-config.json.sample と公開サイトの設定キーの表とスクリプト実体の、設定キーの突合の静的な確認。
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { compareStrings, isRecord } from '../parity/baseline.js'
import { hooksDirectory } from './_helpers/paths.js'
import { comparePathParts, jsonDumps, parseJson, splitLines } from './_helpers/text.js'
import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'

// 意図的に sample の値をスクリプトの既定から離すキー。足すときは離す理由をコメントで残す。
const ALLOWED_VALUE_DIVERGENCE: ReadonlySet<string> = new Set()

// `pecot_hook_enabled "<key>" <default>` の実呼び出し。キーの文字種は制限しない。
// 既定の値は省略を許し、省略は別のケースで落とす。必須にすると、呼び出しごとキーが脱落してすり抜ける。
// eslint-disable-next-line security/detect-unsafe-regex -- 入力は hooks の 1 行。量指定子は固定の区切りで終わり、バックトラックは増えない
const HOOK_ENABLED = /pecot_hook_enabled\s+(?<quote>["'])(?<key>[^"']+)\k<quote>(?:\s+(?<default>true|false)\b)?/gu
const SITE_PAGE = path.resolve(hooksDirectory, '../../../libs/interface-spec/docs/reference/tools/pecot-workflow.rst')
const SITE_SECTION = 'フックの設定'
// list-table の行の先頭のセル（`   * - ``key```）と、3 列目の既定の値（`     - ``true```）。
const SITE_ROW_KEY = /^ {3}\* - ``(?<key>[^`]+)``$/u
const SITE_ROW_DEFAULT = /^ {5}- ``(?<value>true|false)``$/u

interface GateCall {
  readonly key: string
  readonly default: string | undefined
  readonly location: string
}

// hooks/ 直下のエントリも含めた、tests 以外のシェルスクリプト。
function gateScriptPaths(): string[] {
  return globSync('**/*.sh', { cwd: hooksDirectory })
    .filter(relative => !relative.split('/').includes('tests'))
    .toSorted(comparePathParts)
}

// 行末のコメントを落とす。pecot_hook_enabled の呼び出し行の引用符の中に # を含む例は無い。
function stripComment(line: string): string {
  return line.split('#', 1)[0] ?? ''
}

function readLines(relative: string): string[] {
  return splitLines(readFileSync(path.join(hooksDirectory, relative), 'utf8'))
}

function hookEnabledCalls(): GateCall[] {
  const calls: GateCall[] = []
  for (const relative of gateScriptPaths()) {
    for (const [offset, line] of readLines(relative).entries()) {
      for (const match of stripComment(line).matchAll(HOOK_ENABLED)) {
        calls.push({ key: match.groups?.['key'] ?? '', default: match.groups?.['default'], location: `${relative}:${String(offset + 1)}` })
      }
    }
  }
  return calls
}

// スクリプト実体が gate しているキーの集合。
function scriptKeys(): Set<string> {
  return new Set(hookEnabledCalls().map(call => call.key).filter(key => !key.startsWith('$')))
}

// キーから既定の値への写像。同じキーが異なる既定の値で呼ばれていたら落とす。
function scriptDefaults(): Map<string, string> {
  const found = new Map<string, { value: string, location: string }[]>()
  const add = (key: string, value: string, location: string): void => {
    found.set(key, [...found.get(key) ?? [], { value, location }])
  }
  for (const call of hookEnabledCalls()) {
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

// 公開サイトの「フックの設定」の節の表から、キーと既定の値を取り出す。
function siteDefaults(): Map<string, string> {
  const lines = splitLines(readFileSync(SITE_PAGE, 'utf8'))
  const start = lines.indexOf(SITE_SECTION)
  expect(start, `公開サイトの pecot-workflow.rst に見出し \`${SITE_SECTION}\` がありません`).toBeGreaterThanOrEqual(0)
  const defaults = new Map<string, string>()
  const section = lines.slice(start + 2)
  let key: string | undefined
  for (const line of section) {
    if (/^-{3,}$/u.test(line)) break
    const row = SITE_ROW_KEY.exec(line)?.groups?.['key']
    if (row !== undefined) {
      key = row
      continue
    }
    const value = SITE_ROW_DEFAULT.exec(line)?.groups?.['value']
    if (key === undefined || value === undefined) continue
    defaults.set(key, value)
    key = undefined
  }
  return defaults
}

// sample を読む。重複キーは後勝ちで消えるので、先に弾く。sample は値が真偽値だけの平らなオブジェクト。
function sampleConfig(): Map<string, unknown> {
  const raw = readFileSync(path.join(hooksDirectory, 'hooks-config.json.sample'), 'utf8')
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
    const calls = stepSync('pecot_hook_enabled の呼び出しを集める', () => hookEnabledCalls())
    stepSync('既定の値を省略した呼び出しが無いことを確かめる', () => {
      const missing = calls.filter(call => call.default === undefined)
      expect(missing.map(call => `${call.location} キー \`${call.key}\``), '既定の値（true / false）を明示していない pecot_hook_enabled の呼び出しがあります').toEqual([])
    })
  })

  it('sample のキーは、スクリプトが gate するキーと双方向に一致する', async () => {
    await explains('hooks の設定ファイルの見本（`hooks-config.json.sample`）と、スクリプトが参照する設定キーのテストです。見本に存在するキーの集合と、スクリプトで `pecot_hook_enabled` に渡すキーの集合は、過不足なく一致することを確認します。')
    const sample = stepSync('sample のキーを読む', () => new Set(sampleConfig().keys()))
    const scripts = stepSync('スクリプトのキーを集める', () => scriptKeys())
    stepSync('sample とスクリプトのキーが一致することを確かめる', () => {
      expect(difference(scripts, sample), 'スクリプトに存在するが sample に無いキー（sample への追記抜け）').toEqual([])
      expect(difference(sample, scripts), 'sample に存在するがスクリプトから呼ばれていないキー（削除抜け）').toEqual([])
    })
  })

  it('公開サイトの設定キーの表は、スクリプトが gate するキーと既定の値に一致する', async () => {
    await explains('公開サイトの `pecot-workflow.rst` の「フックの設定」の表と、スクリプトが参照する設定キーのテストです。表のキーと既定の値が、スクリプトの `pecot_hook_enabled` に渡すキーと既定の値に、過不足なく一致することを確認します。')
    const site = stepSync('公開サイトの表を読む', () => siteDefaults())
    const defaults = stepSync('スクリプトの既定の値を集める', () => scriptDefaults())
    stepSync('キーと既定の値が一致することを確かめる', () => {
      expect([...site].toSorted(([a], [b]) => compareStrings(a, b)), '公開サイトの表のキーと既定の値（表への追記抜け・削除抜け・既定の食い違い）').toEqual([...defaults].toSorted(([a], [b]) => compareStrings(a, b)))
    })
  })

  it('sample の値は、スクリプトの既定の値と一致する', async () => {
    await explains('設定ファイルの見本の値と、スクリプトの既定の値のテストです。`hooks-config.json.sample` の各キーの値が、スクリプトが指定する既定の値と一致することを確認します。')
    const defaults = stepSync('スクリプトの既定の値を集める', () => scriptDefaults())
    const sample = stepSync('sample の値を読む', () => sampleConfig())
    stepSync('値が一致することを確かめる', () => {
      const mismatches = [...sample]
        .filter(([key, value]) => defaults.has(key) && !ALLOWED_VALUE_DIVERGENCE.has(key) && jsonDumps(value) !== defaults.get(key))
        .map(([key, value]) => [key, value, defaults.get(key)])
      expect(mismatches, 'sample の値がスクリプトの既定と不一致です（キー、sample、スクリプト）').toEqual([])
    })
  })
})
