import { createRequire } from 'node:module'

import { lintText } from '../../lib/lint-text.js'

const RULE_ID = 'ja-no-redundant-expression'
const KATAKANA_TO_HIRAGANA = 0x60
// dict2 の助詞の token は表層の値を持たないので、dict2 の _capture_to_expected が使う助詞を使う。
const HIRAGANA_GA = 0x30_4C

const load = createRequire(import.meta.url)

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null
}

function stringOf(token: unknown, key: string): string | undefined {
  const value = isRecord(token) ? Object.entries(token).find(([name]) => name === key)?.[1] : undefined
  return typeof value === 'string' ? value : undefined
}

function toHiragana(text: string): string {
  return Array.from(text, character => String.fromCodePoint((character.codePointAt(0) ?? 0) - KATAKANA_TO_HIRAGANA)).join('')
}

// text-rules は規則のパッケージを直接宣言しないので、preset が使う版の辞書を preset から解決する。
function dict2Tokens(): readonly unknown[] {
  const fromPreset = createRequire(load.resolve('textlint-rule-preset-ja-technical-writing'))
  const module: unknown = fromPreset('textlint-rule-ja-no-redundant-expression/lib/dictionary.js')
  const entries = isRecord(module) ? module['Dictionary'] : undefined
  const entry: unknown = Array.isArray(entries) ? entries.find(candidate => isRecord(candidate) && candidate['id'] === 'dict2') : undefined
  if (!isRecord(entry) || entry['disabled'] === true || !Array.isArray(entry['tokens'])) {
    throw new TypeError(`${RULE_ID} の辞書 dict2 が見つからないか無効です。辞書の変更を確認してください`)
  }
  const tokens: readonly unknown[] = entry['tokens']
  return tokens
}

// 違反の文をソースに置かず、辞書の tokens から品詞で語を選んで組み立てる。
// 組み立てた文は lintText に通し、規則の報告が 1 件だけ返ることをここで確かめる。
export async function redundantExpression(): Promise<string> {
  const tokens = dict2Tokens()
  const verbs = tokens.filter(token => stringOf(token, 'pos') === '動詞')
  const verb = verbs.map(token => stringOf(token, 'surface_form')).find(form => form !== undefined)
  const noun = tokens.filter(token => stringOf(token, 'pos') === '名詞').map(token => stringOf(token, 'reading')).find(form => form !== undefined)
  const possible = verbs.map(token => stringOf(token, 'basic_form')).findLast(form => form !== undefined)
  if (verb === undefined || noun === undefined || possible === undefined || possible === verb) {
    throw new TypeError(`${RULE_ID} の辞書 dict2 の tokens から動詞・名詞・可能の動詞を選べません。辞書の変更を確認してください`)
  }
  const expression = verb + toHiragana(noun) + String.fromCodePoint(HIRAGANA_GA) + possible
  const findings = await lintText(`${expression}。`, 'fragment')
  const hits = findings.filter(finding => finding.ruleId === RULE_ID)
  if (hits.length !== 1) {
    throw new Error(`組み立てた文に ${RULE_ID} の報告が ${String(hits.length)} 件返りました（1 件のはず）。辞書 dict2 の変更を確認してください`)
  }
  return expression
}
