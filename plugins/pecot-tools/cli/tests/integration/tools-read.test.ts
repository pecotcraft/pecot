// awscli のテストダブルを PATH の先頭に置き、MCP 越しに全ツールのポジティブなテストケース・ネガティブなテストケース・応答の中身を通す統合テスト。
// ツールごとのデータは tool-cases/、1 つのツールだけの引数の組み立ては <ツール名>.test.ts に置く。

/* eslint-disable security/detect-non-literal-fs-filename -- 扱うのは mkdtemp の戻り値と fixture パスだけ */

import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { FailureKind } from '../../src/domain/allowlist.js'
import { ALLOWLIST } from '../../src/domain/allowlist.js'
import { OUTPUT_LIMIT_BYTES } from '../../src/infra/awscli.js'
import { outputSchemaIssues } from '../../src/mcp/tests/_client.js'
import { allTools } from '../../src/mcp/tools/index.js'
import { FAKE_AWS_FIXTURE_DIR } from '../_helpers/fake-aws.js'
import { isRecord } from '../_helpers/records.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { explains } from '../../tests/_helpers/explains.js'
import { givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { compareStrings } from '../_helpers/compare-strings.js'
import { TOOL_CASES } from './tool-cases/index.js'
import type { ToolCase } from './tool-cases/tool-case.js'

/**
awscli のテストダブルを打ち切るまでの待ち時間。hang させる 1 件だけがここに掛かる。
*/
const SHORT_TIMEOUT_MS = 1000

const MINIMAL_ARGUMENTS = tableOf(row => row.minimalArguments)
const EXPECTED_ARGUMENTS = tableOf(row => row.expectedArguments)
const HAPPY_PATH_IDS = tableOf(row => row.happyPathIds)

/**
ツールごとのデータの 1 項目を、ツール名で引ける表に変換する。
*/
function tableOf<T>(pick: (row: ToolCase) => T): Readonly<Record<string, T>> {
  return Object.fromEntries(TOOL_CASES.map(row => [row.name, pick(row)]))
}

/**
ツール名とその許可リストエントリの service / subcommand / JSON 出力の有無。
*/
const TOOL_COMMANDS: readonly {
  readonly name: string
  readonly service: string
  readonly subcommand: string
  readonly jsonOutput: boolean
}[] = ALLOWLIST.map(entry => ({
  name: entry.toolName,
  service: entry.service,
  subcommand: entry.subcommand,
  jsonOutput: entry.jsonOutput,
}))

const PAGINATED_ROWS = TOOL_CASES.flatMap(({ name, pagination }) => (pagination === undefined ? [] : { name, ...pagination }))

const { call, client, installed } = useToolSession({ timeoutMs: SHORT_TIMEOUT_MS })

/**
応答上限を超える出力を返す fixture の置き場。
*/
const largeOutputDirectory = useTemporaryDirectory('pecot-tools-large-output-', { hook: 'all' })

/**
空の出力を返して exit 0 で終わる fixture の置き場。
*/
const emptyOutputDirectory = useTemporaryDirectory('pecot-tools-empty-output-', { hook: 'all' })

beforeAll(() => {
  writeFileSync(
    largeOutputDirectory('large-output.stdout'),
    `{"Functions":["${'x'.repeat(OUTPUT_LIMIT_BYTES)}"]}`,
  )
  writeFileSync(emptyOutputDirectory('empty-output.stdout'), '')
})

afterAll(() => {
  rmSync(largeOutputDirectory(), { recursive: true, force: true })
  rmSync(emptyOutputDirectory(), { recursive: true, force: true })
})

/**
structuredContent が outputSchema に合わない理由。SDK は失敗の結果を検証しないので、失敗もここで見る。
*/
async function outputIssuesOf(name: string, structured: Readonly<Record<string, unknown>>): Promise<readonly string[]> {
  const tool = allTools().find(item => item.name === name)
  if (tool === undefined) throw new Error(`${name} が公開されていません`)
  return outputSchemaIssues(tool, structured)
}

/**
既定 fixture（<service>-<subcommand>.stdout）の JSON。JSON 出力を持つツールだけが読む。
*/
function fixtureJson(command: Readonly<{ service: string, subcommand: string }>): Record<string, unknown> {
  const file = path.join(FAKE_AWS_FIXTURE_DIR, `${command.service}-${command.subcommand}.stdout`)
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed)) throw new Error(`${file} が JSON オブジェクトではありません`)
  return parsed
}

/**
structuredContent から、pecot-tools が足す nextToken（NextToken の転記）と file（書き出し先）を除く。fixture には無い。
*/
function withoutAddedItems(data: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'nextToken' && key !== 'file'))
}

/**
ツール名に対応する期待 argv。表に無ければテーブルの取りこぼしとして落とす。
*/
function expectedArgumentsOf(name: string): readonly string[] {
  // eslint-disable-next-line security/detect-object-injection -- name は ALLOWLIST 由来の静的なツール名
  const expected = EXPECTED_ARGUMENTS[name]
  if (expected === undefined) throw new Error(`期待 argv の表に ${name} がありません`)
  return expected
}

/**
ツール名に対応するポジティブなテストケースの項目 ID。表に無ければ取りこぼしとして落とす。
*/
function happyPathIdsOf(name: string): readonly string[] {
  // eslint-disable-next-line security/detect-object-injection -- name は ALLOWLIST 由来の静的なツール名
  const ids = HAPPY_PATH_IDS[name]
  if (ids === undefined) throw new Error(`ポジティブなテストケースの ID の表に ${name} がありません`)
  return ids
}

/**
引数を省いた最小呼び出しで tools/call する。
*/
async function callMinimal(name: string): Promise<Record<string, unknown>> {
  // eslint-disable-next-line security/detect-object-injection -- name は ALLOWLIST 由来の静的なツール名
  const minimal = MINIMAL_ARGUMENTS[name] ?? {}
  const result = await call(name, minimal)
  return result.structured
}

/**
表のキーを許可リストと比べる。ツール名の並びを揃えて返す。
*/
function sortedNames(names: readonly string[]): readonly string[] {
  return names.toSorted(compareStrings)
}

const ALLOWLIST_NAMES = sortedNames(ALLOWLIST.map(entry => entry.toolName))

describe('全 24 ツールのポジティブなテストケース', () => {
  it.for(TOOL_COMMANDS)('$name が既定 fixture で成功し、引数と structuredContent が期待どおりになる', async (command, context) => {
    await explains(`awscli のテストダブルを使い、すべてのツールのポジティブなテストケースを MCP 経由で確認する統合のテストです。最小の引数で \`${command.name}\` を呼び出した場合に、エラーにならず、awscli に渡った引数と応答の内容が期待どおりであることを確認します。`)
    for (const id of happyPathIdsOf(command.name)) await verifies(context, id)
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    const result = await whenStep('最小の引数でツールを呼ぶ', async () => call(command.name, MINIMAL_ARGUMENTS[command.name] ?? {}))
    const structured = result.structured

    await thenStep('エラーにならず、期待どおりの引数で awscli を動かし、期待どおりの応答を返す', async () => {
      expect(result.isError, `${command.name}: ${JSON.stringify(structured)}`).toBeUndefined()
      expect(structured['kind']).toBeUndefined()
      for (const key of ['ok', 'exitCode', 'data', 'artifacts', 'message']) expect(structured).not.toHaveProperty(key)
      expect(commandCalls(instance), `${command.name} の引数`).toEqual([expectedArgumentsOf(command.name)])
      expect(await outputIssuesOf(command.name, structured), `${command.name} の outputSchema`).toEqual([])

      if (!command.jsonOutput) return
      expect(withoutAddedItems(structured), `${command.name} の structuredContent`).toEqual(fixtureJson(command))
    })
  })

  it('最小引数の表が許可リストと 1:1 で対応する', async () => {
    await explains('ツールを呼び出す最小の引数の表のテストです。表のキーが許可リスト `ALLOWLIST` のツール名と過不足なく一致することを確認します。')
    const table = givenStepSync('ツールごとの表と許可リストがある', () => MINIMAL_ARGUMENTS)
    const names = whenStepSync('表のキーを並べ替える', () => sortedNames(Object.keys(table)))
    thenStepSync('表のキーが許可リストのツール名と過不足なく一致する', () => {
      expect(names).toEqual(ALLOWLIST_NAMES)
    })
  })

  it('ポジティブなテストケースの ID の表が許可リストと 1:1 で対応する', async () => {
    await explains('ポジティブなテストケースの項目 ID の表のテストです。表のキーが許可リスト `ALLOWLIST` のツール名と過不足なく一致することを確認します。')
    const table = givenStepSync('ツールごとの表と許可リストがある', () => HAPPY_PATH_IDS)
    const names = whenStepSync('表のキーを並べ替える', () => sortedNames(Object.keys(table)))
    thenStepSync('表のキーが許可リストのツール名と過不足なく一致する', () => {
      expect(names).toEqual(ALLOWLIST_NAMES)
    })
  })

  it('期待 argv の表が許可リストと 1:1 で対応する', async () => {
    await explains('期待する awscli の引数の表のテストです。表のキーが許可リスト `ALLOWLIST` のツール名と過不足なく一致することを確認します。')
    const table = givenStepSync('ツールごとの表と許可リストがある', () => EXPECTED_ARGUMENTS)
    const names = whenStepSync('表のキーを並べ替える', () => sortedNames(Object.keys(table)))
    thenStepSync('表のキーが許可リストのツール名と過不足なく一致する', () => {
      expect(names).toEqual(ALLOWLIST_NAMES)
    })
  })

  it('項目 ID がツール名から作る接頭辞で始まる', async () => {
    await explains('項目 ID の表のテストです。ポジティブなテストケースとページングの表に含まれるすべての項目 ID が、ツール名を大文字にして `_` を `-` に置き換えた接頭辞で始まることを確認します。')
    const rows = givenStepSync('ポジティブなテストケースとページングの項目 ID の表がある', () => [
      ...Object.entries(HAPPY_PATH_IDS).flatMap(([name, ids]) => ids.map(id => ({ name, id }))),
      ...PAGINATED_ROWS.flatMap(({ name, ids }) => ids.map(id => ({ name, id }))),
    ])
    const prefixed = whenStepSync('項目 ID とツール名から作る接頭辞を組にする', () => rows.map(row => ({
      id: row.id,
      prefix: `PT-${row.name.toUpperCase().replaceAll('_', '-')}-`,
    })))
    thenStepSync('すべての項目 ID が、ツール名から作る接頭辞で始まる', () => {
      for (const row of prefixed) {
        expect(row.id.startsWith(row.prefix), `${row.id} は ${row.prefix} で始まる`).toBe(true)
      }
    })
  })
})

describe('応答の中身', () => {
  it('JSON を出力するツールの結果は、structuredContent の最上位にそのまま含める', async () => {
    await explains('`aws_athena_get_query_execution` の応答のテストです。awscli が JSON を出力した場合は、`structuredContent` の最上位に `QueryExecution` が含まれ、その内容が出力と一致することを確認します。')
    givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    const structured = await whenStep('最小の引数で aws_athena_get_query_execution を呼ぶ', async () => callMinimal('aws_athena_get_query_execution'))
    const execution = structured['QueryExecution']

    thenStepSync('最上位の QueryExecution が出力の内容と一致する', () => {
      expect(isRecord(execution) ? execution['QueryExecutionId'] : undefined)
        .toBe('b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e')
    })
  })

  it('aws_s3_ls は JSON を出力しないため、出力を 1 行ごとの配列にして lines に載せる', async (context) => {
    await verifies(context, 'PT-AWS-S3-LS-02')
    await explains('`aws_s3_ls` の応答のテストです。`s3_uri` を指定せずに実行した場合は、awscli の出力が 1 行ごとの要素を持つ `lines` として返ることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())
    const structured = await whenStep('s3_uri を指定せずに aws_s3_ls を呼ぶ', async () => callMinimal('aws_s3_ls'))

    thenStepSync('出力を 1 行ごとの配列にして lines に載せる', () => {
      expect(commandCalls(instance)).toEqual([['s3', 'ls', '--no-cli-pager']])
      expect(structured).toEqual({
        lines: ['2026-09-01 10:00:00       1024 report.json', '                           PRE logs/'],
      })
    })
  })

  it('s3_uri を渡すと、出力を 1 行 1 要素にして lines に載せる', async (context) => {
    await verifies(context, 'PT-AWS-S3-LS-01')
    await explains('`aws_s3_ls` の応答のテストです。`s3_uri` を指定して実行した場合に、awscli の出力が 1 行を 1 要素とする `lines` として返り、`s3_uri` が awscli の引数に含まれることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    const result = await whenStep('s3_uri を指定して aws_s3_ls を呼ぶ', async () => call('aws_s3_ls', { s3_uri: 's3://example-bucket/logs/' }))

    thenStepSync('s3_uri を引数に含め、出力を 1 行 1 要素にして lines に載せる', () => {
      expect(commandCalls(instance)).toEqual([['s3', 'ls', 's3://example-bucket/logs/', '--no-cli-pager']])
      expect(result.structured).toEqual({
        lines: ['2026-09-01 10:00:00       1024 report.json', '                           PRE logs/'],
      })
    })
  })

  it.for(PAGINATED_ROWS)('$name の NextToken を nextToken へ転記する', async (row, context) => {
    await explains(`ページングを持つツールの応答のテストです。awscli の出力が \`NextToken\` を含む場合は、\`${row.name}\` の \`nextToken\` が同じ値になり、\`outputSchema\` に適合することを確認します。`)
    for (const id of row.ids) await verifies(context, id)
    givenStepSync('NextToken を含む出力を返す awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: row.fixture ?? 'paginated' }))

    const structured = await whenStep('最小の引数でツールを呼ぶ', async () => callMinimal(row.name))

    await thenStep('nextToken に同じ値を載せ、outputSchema に適合する', async () => {
      expect(structured['nextToken']).toBe('eyJuZXh0IjogMX0=')
      expect(structured).not.toHaveProperty('warnings')
      expect(await outputIssuesOf(row.name, structured)).toEqual([])
    })
  })

  it('NextToken の表が max-items のツールと 1:1 で対応する', async () => {
    await explains('ページングのテストが使う表のテストです。表のツール名が、許可リストでページング方式を `max-items` とするツールの名前と過不足なく一致することを確認します。')
    const rows = givenStepSync('NextToken の表と許可リストがある', () => PAGINATED_ROWS)
    const [tableNames, paginatedNames] = whenStepSync('表のツール名と、ページング方式が max-items のツール名を集める', () => [
      rows.map(row => row.name).toSorted(compareStrings),
      ALLOWLIST.filter(entry => entry.pagination === 'max-items')
        .map(entry => entry.toolName)
        .toSorted(compareStrings),
    ])
    thenStepSync('表のツール名が、ページング方式が max-items のツール名と過不足なく一致する', () => {
      expect(tableNames).toEqual(paginatedNames)
    })
  })

  it('ページングを持たないツールは、出力に NextToken があっても nextToken を作らない', async () => {
    await explains('`aws_athena_get_query_execution` の応答のテストです。ページングを持たないツールで `NextToken` を含む出力を返した場合に、`structuredContent` に `nextToken` が含まれないことを確認します。')
    givenStepSync('NextToken を含む出力を返す awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: 'paginated' }))

    const structured = await whenStep('最小の引数で aws_athena_get_query_execution を呼ぶ', async () => callMinimal('aws_athena_get_query_execution'))

    thenStepSync('nextToken を含めない', () => {
      expect(structured).not.toHaveProperty('nextToken')
    })
  })

  it('JSON に宣言されていない最上位のキーがある場合は、そのキーを除き、warnings にキー名を表示する', async () => {
    await explains('`aws_sts_get_caller_identity` の応答のテストです。awscli の出力に `FutureField` のように宣言されていない最上位のキーが含まれる場合に、そのキーが応答から除かれ、`warnings` にキー名が含まれることを確認します。')
    givenStepSync('宣言にないキーを含む出力を返す awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: 'undeclared-key' }))

    const result = await whenStep('aws_sts_get_caller_identity を呼ぶ', async () => call('aws_sts_get_caller_identity'))

    await thenStep('宣言にないキーを除き、warnings にキー名を載せ、outputSchema に適合する', async () => {
      expect(result.isError).toBeUndefined()
      expect(result.structured).toEqual({
        UserId: 'AIDAEXAMPLEUSERID',
        Account: '123456789012',
        Arn: 'arn:aws:iam::123456789012:user/dev',
        warnings: ['Dropped undeclared top-level keys: FutureField'],
      })
      expect(await outputIssuesOf('aws_sts_get_caller_identity', result.structured)).toEqual([])
    })
  })

  it('JSON を出力するツールの出力が空の場合は、空の lines を返し、outputSchema に適合する', async () => {
    await explains('`aws_lambda_list_functions` の応答のテストです。awscli が何も出力せず正常終了した場合は、`lines` が空の配列で返り、`outputSchema` に適合することを確認します。')
    givenStepSync('何も出力しない awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: 'empty-output', fixtureDir: emptyOutputDirectory() }))

    const result = await whenStep('aws_lambda_list_functions を呼ぶ', async () => call('aws_lambda_list_functions'))

    await thenStep('空の lines を返し、outputSchema に適合する', async () => {
      expect(result.isError).toBeUndefined()
      expect(result.structured).toEqual({ lines: [] })
      expect(await outputIssuesOf('aws_lambda_list_functions', result.structured)).toEqual([])
    })
  })

  it('ファイルへの書き出しを伴わないツールの結果には、file を含めない', async () => {
    await explains('`aws_sts_get_caller_identity` の応答のテストです。ファイルへ書き出さないツールを実行した場合に、`structuredContent` に `file` が含まれないことを確認します。')
    givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    const structured = await whenStep('最小の引数で aws_sts_get_caller_identity を呼ぶ', async () => callMinimal('aws_sts_get_caller_identity'))

    thenStepSync('file を含めない', () => {
      expect(structured).not.toHaveProperty('file')
    })
  })
})

describe('失敗種別', () => {
  const FAILURES: readonly {
    readonly fixture: string
    readonly kind: FailureKind
  }[] = [
    { fixture: 'no-credentials', kind: 'auth-missing' },
    { fixture: 'profile-not-found', kind: 'auth-missing' },
    { fixture: 'sso-token-expired', kind: 'auth-expired' },
    { fixture: 'invalid-token', kind: 'auth-invalid' },
    { fixture: 'unrecognized-client', kind: 'auth-invalid' },
    { fixture: 'access-denied', kind: 'permission-denied' },
    { fixture: 'resource-not-found', kind: 'resource-not-found' },
    { fixture: 'invalid-input', kind: 'invalid-input' },
  ]

  it.for(FAILURES)('fixture $fixture の失敗は、失敗の種類 $kind と判定する', async (failure) => {
    await explains(`失敗の種類の判定のテストです。awscli のテストダブルが \`${failure.fixture}\` の失敗を返した場合は、\`${failure.kind}\` と判定してエラーを返し、定義書どおりの項目を含むことを確認します。`)
    givenStepSync('失敗を返す awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: failure.fixture }))

    const result = await whenStep('aws_lambda_get_function_configuration を呼ぶ', async () => call('aws_lambda_get_function_configuration', { function_name: 'x' }))

    await thenStep('失敗の種類を判定し、定義書どおりの項目を含むエラーを返す', async () => {
      expect(result.isError).toBe(true)
      expect(result.structured['kind']).toBe(failure.kind)
      expect(await outputIssuesOf('aws_lambda_get_function_configuration', result.structured)).toEqual([])
      // 失敗の形は全ツールで同じなので、anyOf を持つツールの kind と detail の枝にも通す。
      expect(await outputIssuesOf('aws_scheduler_list_schedules', result.structured)).toEqual([])
      expect(result.structured['detail']).toContain(failure.kind)
      expect(result.structured).not.toHaveProperty('stderr')
      expect(result.structured).not.toHaveProperty('reason')
      const log = result.structured['log']
      expect(typeof log === 'string' && log.length > 0, `log: ${JSON.stringify(log)}`).toBe(true)
    })
  })

  it('アクセスキーが無効で失敗すると、auth-invalid と、キー・プロファイル・リージョンを確かめる案内を返す', async () => {
    await explains('失敗の案内のテストです。awscli が `InvalidClientTokenId` で失敗した場合に、`content` の文がアクセスキー・プロファイル・リージョンの確認を案内し、期限切れとは書かないことを確認します。')
    givenStepSync('InvalidClientTokenId で失敗する awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: 'invalid-token' }))

    const result = await whenStep('aws_sts_get_caller_identity を呼ぶ', async () => client().callTool({ name: 'aws_sts_get_caller_identity', arguments: {} }))

    await thenStep('isError と auth-invalid を返し、キー・プロファイル・リージョンを確かめる案内を content に載せる', async () => {
      expect(result.isError).toBe(true)
      const structured = result.structuredContent
      if (!isRecord(structured)) throw new Error('structuredContent がありません')
      expect(structured['kind']).toBe('auth-invalid')
      expect(await outputIssuesOf('aws_sts_get_caller_identity', structured)).toEqual([])
      const [first] = Array.isArray(result.content) ? result.content : []
      const sentence = first?.type === 'text' ? first.text : ''
      expect(sentence).toMatch(/access key/u)
      expect(sentence).toMatch(/profile/u)
      expect(sentence).toMatch(/region/u)
      expect(sentence).toMatch(/only for an SSO profile/u)
      expect(sentence).not.toMatch(/expired/iu)
    })
  })

  it('高レベルの s3 コマンドが終了コード 1 で失敗した場合も、標準エラー出力から失敗の種類を判定する', async () => {
    await explains('失敗の種類の判定のテストです。`aws_s3_ls` が終了コード `1` で資格情報の不足を示すメッセージを出力した場合に、`auth-missing` と判定されることを確認します。')
    givenStepSync('資格情報の不足を出力する awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed({ fixture: 's3-cp-no-credentials' }))

    const result = await whenStep('aws_s3_ls を呼ぶ', async () => call('aws_s3_ls', { s3_uri: 's3://example-bucket/' }))

    thenStepSync('auth-missing と判定する', () => {
      expect(result.structured).toMatchObject({ kind: 'auth-missing' })
    })
  })
})
