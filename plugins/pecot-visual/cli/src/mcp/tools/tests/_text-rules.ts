// 文章規則の違反を確かめるテストが共有する文と、違反の取り出し。
// 違反文は literal で持たず、語を分けて組み立てる。期待する規則名は literal に固定し、lintText の結果から作らない。

import { isRecord } from '../../../../tests/_helpers/records.js'
import { redundantExpression } from '../../../../tests/_helpers/redundant-expression.js'
import { dataOf } from './_call.js'

export const HYPE_ID = 'no-ai-hype-expressions'
export const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')
export const HYPE_2 = ['ゲーム', 'チェンジャー', 'となる仕組みです。'].join('')
export const HYPE_3 = ['ゲーム', 'チェンジャー', 'となる設計です。'].join('')
export const CLEAN = '処理の流れを説明します。'
export const VIOLATION_MESSAGE_1 = '1 text violations; fix the text without loosening the rules, then run again'
export const VIOLATION_MESSAGE_3 = '3 text violations; fix the text without loosening the rules, then run again'

// 同じ文を止める場所が、同じ規則名の集合を返す。件数・位置は場所ごとに異なるため比べない。
const REDUNDANT = ['設定を変更', await redundantExpression(), '。'].join('')
export const PARITY_TEXT = HYPE + REDUNDANT
export const PARITY_RULES = new Set(['no-ai-hype-expressions', 'ai-tech-writing-guideline', 'ja-no-redundant-expression'])

export function violationsOf(result: Readonly<Record<string, unknown>>): Record<string, unknown>[] {
  const violations = dataOf(result)['violations']
  if (!Array.isArray(violations)) throw new TypeError('violations が配列ではありません')
  return violations.map((entry: unknown) => {
    if (!isRecord(entry)) throw new Error('violations の要素が object ではありません')
    return { ...entry }
  })
}

export function ruleIdsOf(violations: readonly Readonly<Record<string, unknown>>[]): Set<string> {
  return new Set(violations.map(v => String(v['ruleId'])))
}
