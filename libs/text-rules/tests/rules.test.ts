/**
@module-tag component
*/
import { createRequire } from 'node:module'
import { moduleInterop } from '@textlint/module-interop'
import { describe, expect, it } from 'vitest'
import { buildRules, EXCLUDED_RULE_IDS, PRESET_NAMES } from '../index.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-LIBRARY-LINT_TEXT')

const load = createRequire(import.meta.url)

function keysOf(name: string, field: 'rules' | 'rulesConfig'): string[] {
  const preset: unknown = moduleInterop(load(name))
  if (typeof preset !== 'object' || preset === null) {
    throw new TypeError(`${name} は preset ではありません`)
  }
  const value: unknown = Reflect.get(preset, field)
  if (typeof value !== 'object' || value === null) {
    throw new TypeError(`${name} の ${field} がオブジェクトではありません`)
  }
  return Object.keys(value)
}

function ruleIdsOf(name: string): string[] {
  return keysOf(name, 'rules')
}

describe('buildRules', () => {
  it('2 つの preset の rules と rulesConfig は、同じ規則の ID を持つ', async () => {
    await explains('textlint の preset が持つ規則の定義を検証するテストです。2 つの preset のすべてで、`rules` と `rulesConfig` のキーの集合が一致することを確認します。')
    const names = givenStepSync('textlint の 2 つの preset の名前がある', () => PRESET_NAMES)
    const keys = whenStepSync('preset ごとに rules と rulesConfig のキーを取得する', () => names.map(name => ({ rules: keysOf(name, 'rules'), rulesConfig: keysOf(name, 'rulesConfig') })))
    thenStepSync('rules と rulesConfig のキーの集合が、preset ごとに一致する', () => {
      for (const key of keys) {
        expect(new Set(key.rulesConfig)).toEqual(new Set(key.rules))
      }
    })
  })

  it('buildRules は、2 つの preset の規則を、除外した規則と未設定の規則を除いてすべて返す', async () => {
    await explains('規則の一覧を作成する `buildRules` のテストです。2 つの preset の規則のうち、除外した規則と `rulesConfig` にない規則を除いたものが、すべて返ることを確認します。')
    const expected = givenStepSync('除外した規則と未設定の規則を除く、期待する規則の ID がある', () => PRESET_NAMES.flatMap((name) => {
      const configured = new Set(keysOf(name, 'rulesConfig'))
      return ruleIdsOf(name).filter(ruleId => configured.has(ruleId) && !EXCLUDED_RULE_IDS.has(ruleId))
    }))
    const rules = whenStepSync('規則の一覧を作成する', () => buildRules())
    thenStepSync('作成した規則の ID が、期待する規則の ID と一致する', () => {
      expect(new Set(rules.map(rule => rule.ruleId))).toEqual(new Set(expected))
    })
  })

  it('除外する規則の ID は、いずれかの preset に存在し、buildRules の結果に含まれない', async () => {
    await explains('規則の一覧を作成する `buildRules` のテストです。`EXCLUDED_RULE_IDS` の各 ID が、いずれかの preset に存在し、返された一覧には含まれないことを確認します。')
    const all = givenStepSync('2 つの preset が持つ規則の ID がある', () => new Set(PRESET_NAMES.flatMap(name => ruleIdsOf(name))))
    const ids = whenStepSync('規則の一覧を作成する', () => buildRules().map(rule => rule.ruleId))
    thenStepSync('除外した規則の ID が、preset にあり、一覧に含まれない', () => {
      for (const excluded of EXCLUDED_RULE_IDS) {
        expect(all.has(excluded)).toBe(true)
        expect(ids).not.toContain(excluded)
      }
    })
  })
})
