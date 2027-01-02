/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { canAssign, environmentFor, isExclusive, mainFileLocks } from '../../src/domain/parallel-assign.js'
import type { AssignRules } from '../../src/domain/parallel-assign.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

interface Scenario {
  readonly alone: boolean
  readonly locks: readonly string[]
}

const ALONE: Scenario = { alone: true, locks: ['pecot-board-sync'] }
const OTHER_ALONE: Scenario = { alone: true, locks: [] }
const PLAIN: Scenario = { alone: false, locks: [] }
const REVIEW: Scenario = { alone: false, locks: ['pecot-review'] }
const BOARD_SYNC: Scenario = { alone: false, locks: ['pecot-board-sync'] }

function rules(hasSecond: boolean): AssignRules<Scenario> {
  return { hasSecond, isAlone: scenario => scenario.alone, locksOf: scenario => new Set(scenario.locks) }
}

describe('canAssign', () => {
  it.for([
    { name: '重ねない候補で、ほかの Scenario が実行中', candidate: ALONE, running: [PLAIN], expected: false },
    { name: '重ねない候補で、実行中の Scenario が無い', candidate: ALONE, running: [], expected: true },
    { name: '重ねない Scenario が実行中', candidate: PLAIN, running: [ALONE], expected: false },
    { name: '同じファイルを main に置く Scenario が実行中', candidate: REVIEW, running: [REVIEW], expected: false },
    { name: '別のファイルを main に置く Scenario が実行中', candidate: REVIEW, running: [PLAIN, BOARD_SYNC], expected: true },
  ])('2 つ目のテスト環境が無く、$name のとき、$expected を返す', async ({ candidate, running, expected }) => {
    await explains('テスト環境が 1 つの場合の、同時に実行する Scenario の選び方のテストです。重ねない Scenario は単独で実行し、同じファイルを main に置く Scenario は重ねないことを確認します。')
    const given = givenStepSync('2 つ目のテスト環境が無い', () => rules(false))
    const canRun = whenStepSync('候補を実行できるかを求める', () => canAssign(candidate, running, given))
    thenStepSync('期待した判定を返す', () => {
      expect(canRun).toBe(expected)
    })
  })

  it.for([
    { name: '重ねない候補で、ほかの Scenario だけが実行中', candidate: ALONE, running: [PLAIN, BOARD_SYNC], expected: true },
    { name: '重ねない候補で、重ねない Scenario が実行中', candidate: OTHER_ALONE, running: [ALONE, PLAIN], expected: false },
    { name: '重ねない Scenario だけが実行中', candidate: PLAIN, running: [ALONE], expected: true },
    { name: '同じファイルを main に置く重ねない Scenario が実行中', candidate: BOARD_SYNC, running: [ALONE], expected: true },
    { name: '同じファイルを main に置く Scenario が 1 つ目で実行中', candidate: REVIEW, running: [ALONE, REVIEW], expected: false },
  ])('2 つ目のテスト環境があり、$name のとき、$expected を返す', async ({ candidate, running, expected }) => {
    await explains('テスト環境が 2 つの場合の、同時に実行する Scenario の選び方のテストです。重ねない Scenario は 2 つ目で 1 本ずつ実行し、1 つ目の Scenario とは同時に実行することを確認します。')
    const given = givenStepSync('2 つ目のテスト環境がある', () => rules(true))
    const canRun = whenStepSync('候補を実行できるかを求める', () => canAssign(candidate, running, given))
    thenStepSync('期待した判定を返す', () => {
      expect(canRun).toBe(expected)
    })
  })
})

describe('isExclusive と mainFileLocks', () => {
  it.for([
    { name: '@sandbox-exclusive', tags: ['@system-integration', '@github', '@sandbox-exclusive'], exclusive: true, locks: [] },
    { name: '@sandbox-main-pecot-review', tags: ['@github', '@sandbox-main-pecot-review'], exclusive: false, locks: ['pecot-review'] },
    { name: '両方のタグ', tags: ['@sandbox-exclusive', '@sandbox-main-pecot-board-sync'], exclusive: true, locks: ['pecot-board-sync'] },
    { name: 'テストレベルのタグだけ', tags: ['@system-integration'], exclusive: false, locks: [] },
  ])('$name のとき、重ねないかと、main に置くファイルの名前を返す', async ({ tags, exclusive, locks }) => {
    await explains('Scenario のタグから、同時に実行できない Scenario を決める処理のテストです。@sandbox-exclusive のある Scenario は重ねず、@sandbox-main- の後ろの名前を、main のファイルの名前として返すことを確認します。')
    const given = givenStepSync('Scenario のタグがある', () => tags)
    const result = whenStepSync('タグを読む', () => ({ exclusive: isExclusive(given), locks: [...mainFileLocks(given)] }))
    thenStepSync('期待した判定を返す', () => {
      expect(result).toEqual({ exclusive, locks })
    })
  })
})

describe('environmentFor', () => {
  it.for([
    { name: '2 つ目があり、2 つ目で実行する Scenario', isOnSecond: true, second: 'second', expected: 'second' },
    { name: '2 つ目があり、1 つ目で実行する Scenario', isOnSecond: false, second: 'second', expected: 'first' },
    { name: '2 つ目が無く、2 つ目で実行する Scenario', isOnSecond: true, second: undefined, expected: 'first' },
  ])('$name のとき、書き先を $expected にする', async ({ isOnSecond, second, expected }) => {
    await explains('Scenario の書き先のテスト環境を選ぶ処理のテストです。2 つ目のテスト環境があり、2 つ目で実行する Scenario の場合だけ、2 つ目を返すことを確認します。')
    const first = givenStepSync('1 つ目のテスト環境がある', () => 'first')
    const result = whenStepSync('書き先を求める', () => environmentFor(isOnSecond, first, second))
    thenStepSync('期待したテスト環境を返す', () => {
      expect(result).toBe(expected)
    })
  })
})
