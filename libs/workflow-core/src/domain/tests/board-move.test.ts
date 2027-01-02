/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { COLUMN_CONFIG_KEYS, LABEL_CONFIG_KEYS, decideBoardMove } from '../board-move.js'
import type { BoardMoveInput, MovableColumn } from '../board-move.js'
import type { Readiness } from '../readiness.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'

testFeature('PA-ACTION-BOARD_SYNC')

const blockerReferenceerence = createIssueReference(createRepositoryReference('acme', 'app'), 7)

function readinessOf(kind: Readiness['kind'], over: Partial<Readiness> = {}): Readiness {
  return {
    kind,
    stackOn: undefined,
    reason: kind === 'blocked' ? { code: 'waits-merge', issues: [{ issue: blockerReferenceerence, reason: undefined }] } : undefined,
    needsReview: false,
    attention: [],
    ...over,
  }
}

function decide(over: Partial<BoardMoveInput> = {}): ReturnType<typeof decideBoardMove> {
  return decideBoardMove(input(over))
}

function input(over: Partial<BoardMoveInput> = {}): BoardMoveInput {
  return {
    eligible: true,
    column: 'Ready',
    label: 'Todo',
    hasStarted: false,
    hasPrerequisites: true,
    readiness: readinessOf('startable'),
    available: { blocked: true, needsAttention: true, todo: true },
    ...over,
  }
}

const KINDS: readonly Readiness['kind'][] = ['startable', 'stackable', 'blocked']

describe('decideBoardMove の列', () => {
  const moves: readonly { readonly column: string, readonly kind: Readiness['kind'], readonly to: MovableColumn }[] = [
    { column: 'Ready', kind: 'blocked', to: 'Blocked' },
    { column: 'Blocked', kind: 'startable', to: 'Ready' },
    { column: 'Blocked', kind: 'stackable', to: 'Ready' },
    { column: 'Active', kind: 'blocked', to: 'Blocked' },
    { column: 'In Review', kind: 'blocked', to: 'Blocked' },
    { column: 'Active', kind: 'startable', to: 'Ready' },
    { column: 'Active', kind: 'stackable', to: 'Ready' },
    { column: 'In Review', kind: 'startable', to: 'Ready' },
    { column: 'In Review', kind: 'stackable', to: 'Ready' },
  ]
  it.each(moves)('作業の跡が存在しない Issue で、列 $column と判定 $kind の組み合わせは、$to に動かす', async ({ column, kind, to }) => {
    await explains(`Issue をボードのどの列へ動かすか決める関数（\`decideBoardMove\`）のテストです。作業の跡が存在しない Issue の、列 \`${column}\` と判定 \`${kind}\` の組み合わせでは、\`${to}\` へ動かすことを確認します。`)
    const readiness = givenStepSync(`作業の跡が存在せず、列が ${column} で、判定が ${kind} の Issue がある`, () => readinessOf(kind))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ column, readiness }))
    thenStepSync(`列 ${to} への移動を返す`, () => {
      expect(move?.column).toStrictEqual({ from: column, to, reason: readiness })
    })
  })

  const stays: readonly { readonly column: string, readonly kind: Readiness['kind'] }[] = [
    { column: 'Ready', kind: 'startable' },
    { column: 'Ready', kind: 'stackable' },
    { column: 'Blocked', kind: 'blocked' },
  ]
  it.each(stays)('作業の跡が存在しない Issue で、列 $column と判定 $kind の組み合わせは、動かさない', async ({ column, kind }) => {
    await explains(`Issue をボードのどの列へ動かすか決める関数（\`decideBoardMove\`）のテストです。作業の跡が存在しない Issue の、列 \`${column}\` と判定 \`${kind}\` の組み合わせでは、列を動かさず \`undefined\` を返すことを確認します。`)
    const readiness = givenStepSync(`作業の跡が存在せず、列が ${column} で、判定が ${kind} の Issue がある`, () => readinessOf(kind))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ column, readiness }))
    thenStepSync('動かさない', () => {
      expect(move).toBeUndefined()
    })
  })

  it.each(['Backlog', 'Pending', 'Archived'])('列が %s の場合は、どの判定でも動かさない', async (column) => {
    await explains('列が `Backlog`・`Pending`・`Archived` の Issue のテストです。要見直しの判定でも、判定の種類にかかわらず、動かさず `undefined` を返すことを確認します。')
    const readinesses = givenStepSync(`列 ${column} にある、要見直しを示す Issue と、3 種類の判定がある`, () => KINDS.map(kind => readinessOf(kind, { needsReview: true })))
    const moves = whenStepSync('判定ごとに Issue を動かす先を決める', () => readinesses.map(readiness => decide({ column, readiness })))
    thenStepSync('どの判定でも動かさない', () => {
      expect(moves).toEqual([undefined, undefined, undefined])
    })
  })

  it.each(['Ready', 'Blocked', 'Active', 'In Review'])('作業の跡がある場合は、列が %s でも、どの判定でも列を動かさない', async (column) => {
    await explains('作業の跡がある Issue のテストです。列が `Ready`・`Blocked`・`Active`・`In Review` のいずれでも、判定の種類にかかわらず、列の移動を返さないことを確認します。')
    const readinesses = givenStepSync(`列 ${column} にある、作業の跡を持つ Issue と、3 種類の判定がある`, () => KINDS.map(kind => readinessOf(kind)))
    const moves = whenStepSync('判定ごとに Issue を動かす先を決める', () => readinesses.map(readiness => decide({ column, hasStarted: true, readiness })))
    thenStepSync('どの判定でも列の移動を返さない', () => {
      expect(moves.map(move => move?.column)).toEqual([undefined, undefined, undefined])
    })
  })

  it.each(['Ready', 'Active', 'In Review'])('作業の跡があり、列 %s と判定 blocked の組み合わせは、食い違いを返す', async (column) => {
    await explains('作業の跡があり、判定が `blocked` の Issue のテストです。列が `Ready`・`Active`・`In Review` のとき、列を動かさず、待っている前提とともに食い違い（`conflict`）を返すことを確認します。')
    const readiness = givenStepSync(`作業の跡があり、列が ${column} で、判定が blocked の Issue がある`, () => readinessOf('blocked'))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ column, hasStarted: true, readiness }))
    thenStepSync('列を動かさず、待っている前提とともに食い違いを返す', () => {
      expect(move).toStrictEqual({
        conflict: { column, issues: [blockerReferenceerence] },
        missing: [],
      })
    })
  })

  it('作業の跡があり、列 Blocked と判定 blocked の組み合わせは、食い違いとして扱わない', async () => {
    await explains('作業の跡があり、列 `Blocked` と判定 `blocked` の Issue のテストです。列と判定が一致しているため、食い違いを返さず `undefined` を返すことを確認します。')
    const readiness = givenStepSync('作業の跡があり、列が Blocked で、判定が blocked の Issue がある', () => readinessOf('blocked'))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ column: 'Blocked', hasStarted: true, readiness }))
    thenStepSync('食い違いを返さない', () => {
      expect(move).toBeUndefined()
    })
  })

  it('ボードに追加されていない Issue は、動かさない', async () => {
    await explains('ボードに追加されていない Issue のテストです。列が存在しないため、判定が `blocked` でも、`undefined` を返すことを確認します。')
    const readiness = givenStepSync('ボードに追加されておらず、判定が blocked の Issue がある', () => readinessOf('blocked'))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ column: undefined, readiness }))
    thenStepSync('動かさない', () => {
      expect(move).toBeUndefined()
    })
  })

  it('対象外の Issue は、何も返さない', async () => {
    await explains('対象外の Issue のテストです。判定が `blocked` でも、`undefined` を返すことを確認します。')
    const readiness = givenStepSync('対象外で、判定が blocked の Issue がある', () => readinessOf('blocked'))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ eligible: false, readiness }))
    thenStepSync('何も返さない', () => {
      expect(move).toBeUndefined()
    })
  })

  it('判定を取得できない場合は、何も返さない', async () => {
    await explains('判定を取得できない Issue のテストです。判定が存在しない場合も、判定の理由が `unreadable` の場合も、`undefined` を返すことを確認します。')
    const readinesses = givenStepSync('判定が存在しない Issue と、判定の理由が unreadable の Issue がある', () => [undefined, readinessOf('blocked', { reason: { code: 'unreadable' } })])
    const moves = whenStepSync('それぞれの Issue を動かす先を決める', () => readinesses.map(readiness => decide({ readiness })))
    thenStepSync('2 件とも undefined を返す', () => {
      expect(moves).toEqual([undefined, undefined])
    })
  })

  it('Blocked の列が存在しないボードでは、動かさずに missing へ入れる', async () => {
    await explains('`Blocked` の列が存在しないボードのテストです。判定が `blocked` の Issue は動かさず、不足している列として `Blocked` を `missing` に入れて返すことを確認します。')
    const board = givenStepSync('Blocked の列が存在しないボードと、判定が blocked の Issue がある', () => ({ readiness: readinessOf('blocked'), available: { blocked: false, needsAttention: true, todo: true } }))
    const move = whenStepSync('Issue を動かす先を決める', () => decide(board))
    thenStepSync('動かさず、不足している列として Blocked を返す', () => {
      expect(move).toStrictEqual({ missing: ['Blocked'] })
    })
  })

  it('Blocked の列が存在しなくても、Ready に戻す動きは止めない', async () => {
    await explains('`Blocked` の列が存在しないボードのテストです。列が `Active` で、判定が着手できる場合は、`Ready` へ戻す動きを返し、`missing` は空であることを確認します。')
    const available = givenStepSync('Blocked の列を持たないボードと、Active の列にある着手できる Issue がある', () => ({ blocked: false, needsAttention: true, todo: true }))
    const move = whenStepSync('Issue を動かす先を決める', () => decide({ column: 'Active', available }))
    thenStepSync('Ready へ戻す動きを返し、不足している列は空になる', () => {
      expect(move?.column?.to).toBe('Ready')
      expect(move?.missing).toStrictEqual([])
    })
  })
})

describe('decideBoardMove の札', () => {
  it.each(['Todo', undefined, 'In Progress'])('作業の跡が存在せず要見直しで、札の値が %s の場合は、Needs Attention を書き込む', async (label) => {
    await explains('作業の跡が存在せず、要見直しと判定された Issue のテストです。札の値が `Todo`・`In Progress`・存在しない場合のいずれでも、札に `Needs Attention` を書き込むことを確認します。')
    const readiness = givenStepSync(`列が Blocked で、札の値が ${String(label)} で、要見直しの Issue がある`, () => readinessOf('blocked', { needsReview: true }))
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Blocked', label, readiness }))
    thenStepSync('札に Needs Attention を書き込む', () => {
      expect(move?.label).toBe('Needs Attention')
    })
  })

  it('作業の跡が存在せず要見直しで、札の値が Needs Attention の場合は、書き込まない', async () => {
    await explains('作業の跡が存在せず、要見直しと判定された Issue のテストです。札がすでに `Needs Attention` の場合は、何も書き込まず `undefined` を返すことを確認します。')
    const readiness = givenStepSync('列が Blocked で、札が Needs Attention で、要見直しの Issue がある', () => readinessOf('blocked', { needsReview: true }))
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Blocked', label: 'Needs Attention', readiness }))
    thenStepSync('何も書き込まない', () => {
      expect(move).toBeUndefined()
    })
  })

  it('見直しが不要になり、札が Needs Attention の場合は、Todo に戻す', async () => {
    await explains('札が `Needs Attention` の `Blocked` の Issue が、着手できる状態になった場合のテストです。列を `Ready` へ動かし、札も `Todo` に戻すことを確認します。')
    const readiness = givenStepSync('列が Blocked で、札が Needs Attention で、着手できる Issue がある', () => readinessOf('startable'))
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Blocked', label: 'Needs Attention', readiness }))
    thenStepSync('列を Ready へ動かし、札を Todo に戻す', () => {
      expect(move).toStrictEqual({
        column: { from: 'Blocked', to: 'Ready', reason: readinessOf('startable') },
        label: 'Todo',
        missing: [],
      })
    })
  })

  it('前提を持たない Issue の Needs Attention は、Todo に戻さない', async () => {
    await explains('前提を持たない Issue の札が `Needs Attention` の場合のテストです。前提の判定とは関係がないため、`Todo` に戻さず `undefined` を返すことを確認します。')
    const hasPrerequisites = givenStepSync('列が Ready で、札が Needs Attention で、前提を持たない Issue がある', () => false)
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Ready', label: 'Needs Attention', hasPrerequisites }))
    thenStepSync('Todo に戻さない', () => {
      expect(move).toBeUndefined()
    })
  })

  it('作業の跡がある場合は、札を書き込まない', async () => {
    await explains('作業の跡がある Issue が、要見直しと判定された場合のテストです。札は書き込まず、`undefined` を返すことを確認します。')
    const readiness = givenStepSync('作業の跡があり、列が Active で、要見直しの Issue がある', () => readinessOf('startable', { needsReview: true }))
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Active', label: 'Todo', hasStarted: true, readiness }))
    thenStepSync('札を書き込まない', () => {
      expect(move).toBeUndefined()
    })
  })

  it('Needs Attention の札が存在しないボードでは、書き込まずに missing へ入れる', async () => {
    await explains('札の `Needs Attention` が存在しないボードのテストです。要見直しの Issue でも札は書き込まず、不足している札として `Needs Attention` を `missing` に入れて返すことを確認します。')
    const board = givenStepSync('Needs Attention の札が存在しないボードと、要見直しの Issue がある', () => ({ readiness: readinessOf('blocked', { needsReview: true }), available: { blocked: true, needsAttention: false, todo: true } }))
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Blocked', ...board }))
    thenStepSync('札は書き込まず、不足している札として Needs Attention を返す', () => {
      expect(move).toStrictEqual({ missing: ['Needs Attention'] })
    })
  })

  it('Todo の札が存在しないボードでは、書き込まずに missing へ入れる', async () => {
    await explains('札の `Todo` が存在しないボードのテストです。札を戻す場合でも書き込まず、不足している札として `Todo` を `missing` に入れて返すことを確認します。')
    const available = givenStepSync('Todo の札が存在しないボードと、札が Needs Attention の Issue がある', () => ({ blocked: true, needsAttention: true, todo: false }))
    const move = whenStepSync('Issue を動かす先と札を決める', () => decide({ column: 'Ready', label: 'Needs Attention', available }))
    thenStepSync('札は書き込まず、不足している札として Todo を返す', () => {
      expect(move).toStrictEqual({ missing: ['Todo'] })
    })
  })
})

describe('設定のキーの対応', () => {
  it('列と札の表示名を、設定のキーに対応づける', async () => {
    await explains('列と札の表示名の対応表（`COLUMN_CONFIG_KEYS`・`LABEL_CONFIG_KEYS`）のテストです。表示名が、設定ファイルのキー（`in_review` など）に対応づけられていることを確認します。')
    const tables = givenStepSync('列と札の表示名の対応表がある', () => ({ columns: COLUMN_CONFIG_KEYS, labels: LABEL_CONFIG_KEYS }))
    const keys = whenStepSync('対応表の内容を読み出す', () => ({ columns: { ...tables.columns }, labels: { ...tables.labels } }))
    thenStepSync('表示名が設定のキーに対応づけられている', () => {
      expect(keys.columns).toStrictEqual({ 'Blocked': 'blocked', 'In Review': 'in_review', 'Ready': 'ready' })
      expect(keys.labels).toStrictEqual({ 'Needs Attention': 'needs_attention', 'Todo': 'todo' })
    })
  })
})
