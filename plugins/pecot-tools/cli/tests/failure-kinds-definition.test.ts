/**
@module-tag component
*/
// 定義書の exit_status[].kind を、実装が返しうる名前と比べる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

import { FAILURE_KINDS, type FailureKind } from '../src/domain/allowlist.js'
import { ALLOWLIST } from '../src/mcp/tools/index.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PT-MCP-COMMON')

const AUTHORED_PATH = path.resolve(import.meta.dirname, '../../interface/authored.yaml')
const ExitStatusSchema = z.object({ kind: z.string() })
const EntrySchema = z.object({ exit_status: z.array(ExitStatusSchema) })
const AuthoredSchema = z.object({ entries: z.record(z.string(), EntrySchema) })

const authored = AuthoredSchema.parse(parseYaml(readFileSync(AUTHORED_PATH, 'utf8')))
const entries = new Map(Object.entries(authored.entries))
function kindsOf(id: string): readonly string[] {
  const entry = entries.get(id)
  return entry === undefined ? [] : entry.exit_status.map(status => status.kind)
}
function idOf(toolName: string): string {
  const name = toolName.toUpperCase()
  return `PT-${name.replaceAll('_', '-')}`
}
const sorted = (kinds: readonly string[]): readonly string[] => kinds.toSorted((a, b) => a.localeCompare(b))

// classifyFailure は、どの awscli 呼び出しの stderr にも同じ表を使う。
const AWSCLI_KINDS: readonly FailureKind[] = [
  'invalid-input',
  'awscli-missing',
  'auth-missing',
  'auth-expired',
  'auth-invalid',
  'permission-denied',
  'resource-not-found',
  'region-missing',
  'throttled',
  'connection-failed',
  'timeout',
  'other',
]
// 実行前の拒否（reject）で not-allowed を返すのは、Athena の start-query-execution だけ。
// クエリの未完了のエラーを返すのは、Athena の get-query-results だけ。
const EXTRA_KINDS = new Map<string, FailureKind>([
  ['aws_athena_start_query_execution', 'not-allowed'],
  ['aws_athena_get_query_results', 'query-not-finished'],
])

describe('定義書の exit_status と実装', () => {
  it('定義書の exit_status の kind を集めた集合が、実装の FAILURE_KINDS と一致する', async () => {
    await explains('定義書（`interface/authored.yaml`）の `exit_status` に書いた失敗の種類と、実装が返す種類を比較するテストです。すべての項目の `exit_status` の `kind` を重複なく集めた一覧が、`FAILURE_KINDS` と一致することを確認します。')
    const ids = givenStepSync('定義書にすべての項目の exit_status が書かれている', () => Object.keys(authored.entries))
    const defined = whenStepSync('定義書の kind を集める', () => ids.flatMap(id => kindsOf(id)))

    thenStepSync('重複を除いた kind が、実装の FAILURE_KINDS と一致する', () => {
      expect(sorted([...new Set(defined)])).toEqual(sorted(FAILURE_KINDS))
    })
  })

  it.each(ALLOWLIST.map(entry => entry.toolName))('ツール %s の exit_status は、awscli の実行の失敗で返しうる種類と一致する', async (toolName) => {
    await explains('定義書（`interface/authored.yaml`）の `exit_status` に書いた失敗の種類と、実装が返す種類を比較するテストです。許可リストの各ツールで、共通の種類と一致することを確認します。Athena では、`start-query-execution` に `not-allowed` が、`get-query-results` に `query-not-finished` が加わります。')
    const expected = givenStepSync('許可リストのツールが返しうる失敗の種類が決まっている', () => {
      const extra = EXTRA_KINDS.get(toolName)
      return extra === undefined ? AWSCLI_KINDS : [...AWSCLI_KINDS, extra]
    })

    const actual = whenStepSync('定義書の kind を集める', () => sorted(kindsOf(idOf(toolName))))

    thenStepSync('定義書の kind が、返しうる失敗の種類と一致する', () => {
      expect(actual).toEqual(sorted(expected))
    })
  })

  // SSO の 2 件は awscli を許可リスト経由で呼ばない。失敗の名前は login-registry が classifyFailure で決める。
  it('aws_sso_login の exit_status は、返しうる種類と一致する', async () => {
    await explains('定義書（`interface/authored.yaml`）の `exit_status` に書いた失敗の種類と、実装が返す種類を比較するテストです。`aws_sso_login` の `exit_status` の種類が、awscli の実行で共通の種類と一致することを確認します。')
    const id = givenStepSync('定義書に aws_sso_login の項目がある', () => 'PT-AWS-SSO-LOGIN')
    const actual = whenStepSync('定義書の kind を集める', () => sorted(kindsOf(id)))
    thenStepSync('定義書の kind が、awscli の実行で共通の種類と一致する', () => {
      expect(actual).toEqual(sorted(AWSCLI_KINDS))
    })
  })

  it('aws_sso_login_status の exit_status は、awscli-missing を除いた種類と一致する', async () => {
    await explains('定義書（`interface/authored.yaml`）の `exit_status` に書いた失敗の種類と、実装が返す種類を比較するテストです。`aws_sso_login_status` の `exit_status` の種類が、`awscli-missing` を除いた共通の種類と一致することを確認します。')
    const expected = givenStepSync('awscli-missing を除いた共通の失敗の種類が決まっている', () =>
      AWSCLI_KINDS.filter(kind => kind !== 'awscli-missing'))

    const actual = whenStepSync('定義書の kind を集める', () => sorted(kindsOf('PT-AWS-SSO-LOGIN-STATUS')))
    thenStepSync('定義書の kind が、awscli-missing を除いた種類と一致する', () => {
      expect(actual).toEqual(sorted(expected))
    })
  })
})
