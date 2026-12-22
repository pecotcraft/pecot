// 定義書の exit_status[].kind を、MCP の結果の kind に入る FAILURE_KINDS と、ツールごとの実装と比べる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

import { KIND_BY_CLASS } from '@pecot/workflow-core/commands-shared/failure.js'
import { FAILURE_KINDS } from '@pecot/workflow-core/commands-shared/failure-kind.js'
import { explains } from './_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'
import { TOOLS } from '../src/commands/registry.js'
import { interfaceIdOf } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { compareStrings } from '@pecot/workflow-core/domain/python-format.js'
import { collectReturnedKinds, type ReturnedKind } from './_helpers/returned-kinds.js'

const AUTHORED = path.resolve(import.meta.dirname, '../../interface/authored.yaml')
// FAILURE_KINDS を共有する actions の定義書
const ACTIONS_AUTHORED = path.resolve(import.meta.dirname, '../../../../libs/actions/interface/authored.yaml')
const ExitSchema = z.object({ kind: z.string() })
const EntrySchema = z.object({ exit_status: z.array(ExitSchema) })
const AuthoredSchema = z.object({ entries: z.record(z.string(), EntrySchema) })

const authored = AuthoredSchema.parse(parseYaml(readFileSync(AUTHORED, 'utf8')))
const entries = Object.entries(authored.entries)
const actionsAuthored = AuthoredSchema.parse(parseYaml(readFileSync(ACTIONS_AUTHORED, 'utf8')))
const allEntries = [...Object.values(authored.entries), ...Object.values(actionsAuthored.entries)]
const definedKinds = new Set(allEntries.flatMap(entry => entry.exit_status.map(element => element.kind)))

// MCP のサーバがツールの外で返す名前。セッションのディレクトリの未決定と、git の外の directory
const FROM_SERVER: ReadonlySet<string> = new Set(['session-directory-unresolved', 'git-unresolved'])

// MCP のサーバがどのツールでも返す名前。想定外の例外・入力の検証の誤りと、サーバがツールの外で返す名前
const UNIVERSAL: readonly string[] = ['other', 'invalid-input', ...FROM_SERVER]

// 型からは返りうるが、引数の値や呼ぶ順で実際には返らない所（ファイル・名前・項目）
const UNREACHABLE: readonly { readonly file: string, readonly kinds: readonly string[], readonly ids: readonly string[] }[] = [
  // キーごとの操作の表のうち、値を確かめるのは set だけ
  { file: 'project.ts', kinds: ['invalid-input'], ids: ['PW-PROJECT-GET', 'PW-PROJECT-UNSET'] },
]

function isUnreachable(id: string, { kind, at }: ReturnedKind): boolean {
  return UNREACHABLE.some(row => at.startsWith(`${row.file}:`) && row.kinds.includes(kind) && row.ids.includes(id))
}

// 例外のクラスから決まる名前。どのツールが投げうるかは、ソースからたどれない
const KINDS_FROM_EXCEPTIONS: ReadonlySet<string> = new Set([...KIND_BY_CLASS.map(([, kind]) => kind), 'other'])

const returned = collectReturnedKinds()

const kindsById: ReadonlyMap<string, ReadonlySet<string>> = new Map(entries.map(([id, entry]) => [id, new Set(entry.exit_status.map(row => row.kind))]))

function kindsOf(id: string): ReadonlySet<string> {
  return kindsById.get(id) ?? new Set()
}

describe('FAILURE_KINDS', () => {
  it('pecot-workflow と actions の定義書の exit_status に出る kind の集合と一致する', async () => {
    await explains('失敗の種別 `FAILURE_KINDS` のテストです。pecot-workflow と actions の定義書の `exit_status` に出てくる `kind` の集合が、両者の共有する `FAILURE_KINDS` と一致することを確認します。')
    const kinds = givenStepSync('FAILURE_KINDS の名前の集合がある', () => new Set(FAILURE_KINDS))
    const defined = whenStepSync('2 つの定義書の exit_status に出る kind の集合を読む', () => definedKinds)
    thenStepSync('定義書の kind の集合が FAILURE_KINDS と一致する', () => {
      expect(defined).toEqual(kinds)
    })
  })

  it('名前に重複が存在しない', async () => {
    await explains('失敗の種別 `FAILURE_KINDS` のテストです。`FAILURE_KINDS` の名前に重複がなく、すべて異なる名前であることを確認します。')
    const names = givenStepSync('FAILURE_KINDS の名前の一覧がある', () => FAILURE_KINDS)
    const unique = whenStepSync('重複を除いた名前を集める', () => new Set(names))
    thenStepSync('重複を除いた名前の数が、一覧の数と同じになっている', () => {
      expect(unique.size).toBe(FAILURE_KINDS.length)
    })
  })
})

describe('項目ごとの exit_status', () => {
  it('どのツールでも返りうる名前を、すべての項目が持つ', async () => {
    await explains('定義書の項目ごとの `exit_status` のテストです。どのツールでも返りうる 4 つの名前（`other`・`git-unresolved` など）を、すべての項目が持つことを確認します。')
    const universal = givenStepSync('どのツールでも返りうる共通の名前がある', () => UNIVERSAL)
    const missing = whenStepSync('項目が持たない共通の名前を集める', () => entries.flatMap(([id]) => universal.filter(kind => !kindsOf(id).has(kind)).map(kind => `${id} ${kind}`)))
    thenStepSync('持たない名前が無い', () => {
      expect(missing).toEqual([])
    })
  })

  it('ソースから、全ツールの run を見つける', async () => {
    await explains('定義書の項目ごとの `exit_status` のテストです。ソースから集めた `run` の項目が、登録済みのツールの項目と一致することを確認します。')
    const sourceIds = givenStepSync('ソースから集めた run の項目がある', () => [...returned].map(([id]) => id))
    const registered = whenStepSync('登録済みのツールの項目を並べる', () => TOOLS.map(tool => interfaceIdOf(tool.name)).toSorted(compareStrings))
    thenStepSync('ソースの項目が登録済みのツールの項目と一致する', () => {
      expect(sourceIds.toSorted(compareStrings)).toEqual(registered)
    })
  })

  it('ツールが stopWith・CommandExit に渡す名前を、その項目が持つ', async () => {
    await explains('定義書の項目ごとの `exit_status` のテストです。ツールが `stopWith` や `CommandExit` に渡す失敗の名前が、対応する項目の `exit_status` に含まれることを確認します。')
    const sourceReturned = givenStepSync('ツールが stopWith・CommandExit に渡す名前がある', () => returned)
    const missing = whenStepSync('項目が持たない失敗の名前を集める', () => [...sourceReturned].flatMap(([id, kinds]) => [...new Set(kinds.filter(returnedKind => !isUnreachable(id, returnedKind)).map(({ kind }) => kind))]
      .filter(kind => !kindsOf(id).has(kind))
      .map(kind => `${id} ${kind}`)))
    thenStepSync('持たない名前が無い', () => {
      expect(missing.toSorted(compareStrings)).toEqual([])
    })
  })

  it('返らないとみなす箇所は、どれもソースに残っている', async () => {
    await explains('定義書の項目ごとの `exit_status` のテストです。実際には返らないものとして除外している箇所が、いずれもソースに実在し、古くなっていないことを確認します。')
    const unreachable = givenStepSync('実際には返らないものとして除外している箇所がある', () => UNREACHABLE)
    const stale = whenStepSync('ソースに残っていない除外の箇所を集める', () => unreachable.flatMap(row => row.ids.flatMap(id => row.kinds
      .filter(kind => (returned.get(id) ?? []).every(returnedKind => returnedKind.kind !== kind || !isUnreachable(id, returnedKind)))
      .map(kind => `${row.file} ${id} ${kind}`))))
    thenStepSync('古い箇所が無い', () => {
      expect(stale).toEqual([])
    })
  })

  it('例外から決まらない名前は、ツールがどこかで返す', async () => {
    await explains('定義書の項目ごとの `exit_status` のテストです。例外のクラスとサーバから決まらない失敗の名前が、定義書にあるものはすべて、いずれかのツールの実装で返されることを確認します。')
    const definedEntries = givenStepSync('定義書の項目ごとの exit_status がある', () => entries)
    const unused = whenStepSync('どのツールも返さない名前を集める', () => definedEntries.flatMap(([id, entry]) => {
      const kinds = new Set((returned.get(id) ?? []).map(({ kind }) => kind))
      return [...new Set(entry.exit_status.map(row => row.kind))]
        .filter(kind => !KINDS_FROM_EXCEPTIONS.has(kind) && !FROM_SERVER.has(kind) && !kinds.has(kind))
        .map(kind => `${id} ${kind}`)
    }))
    thenStepSync('返さない名前が無い', () => {
      expect(unused.toSorted(compareStrings)).toEqual([])
    })
  })
})
