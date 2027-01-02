/**
@module-tag component-integration
*/
// 拒否（`-` 始まりの値・shorthand の項目値など）が awscli を起動せずに失敗することを固定する。
// 応答が「-32602」「inputSchema 違反の text」「structuredContent の kind」のどの群に入るかも、ここで固定する。

import { beforeEach, describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { useToolSession, type RawResult } from '../_helpers/tool-session.js'
import { verifies } from '../_helpers/verifies.js'
import { TOOL_CASES } from './tool-cases/index.js'

testFeature('PT-MCP-COMMON')

/**
SDK が inputSchema 違反の text に載せる接頭辞。
*/
const INVALID_PARAMS_TEXT = 'Input validation error'

const { assertIsError, callLog, callRaw, client, installed } = useToolSession()
beforeEach(() => {
  installed()
})

/**
ハンドラに到達しない違反の応答の形と、awscli が起動しないことを確かめ、content の text をつないで返す。
*/
function assertSchemaError(
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- SDK の応答は mutable な型
  result: Readonly<RawResult>,
): string {
  expect(result.isError).toBe(true)
  // ハンドラが実行されていない証拠。実行されていれば ExecutionResult の structuredContent が付く。
  expect(result.structuredContent, 'ハンドラが実行された').toBeUndefined()
  expect(callLog(), 'awscli が起動した').toEqual([])

  return result.content.map(part => (part.type === 'text' ? part.text : '')).join('\n')
}

const GIVEN = 'awscli のテストダブルがあり、MCP のサーバにつながっている'
const ATHENA = 'aws_athena_start_query_execution'

describe('`-` 始まりの値', () => {
  it('フラグで渡す文字列の値が - で始まる場合は、拒否せず --flag=value の 1 つの引数にして実行する', async () => {
    await explains('`aws_logs_filter_log_events` の引数の組み立てのテストです。`filter_pattern` に除外を表す `-INFO` を指定した場合に、エラーにならず、awscli へ `--filter-pattern=-INFO` の 1 つの引数で渡されることを確認します。')
    // CloudWatch Logs の除外パターン（-INFO）。実 awscli 2.36.40 が受理することを確認している。
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('- で始まる filter_pattern で aws_logs_filter_log_events を呼ぶ', async () => callRaw('aws_logs_filter_log_events', { log_group_name: 'g', filter_pattern: '-INFO' }))

    thenStepSync('拒否せず、awscli へ --filter-pattern=-INFO の 1 つの引数で渡す', () => {
      expect(result.isError).toBeUndefined()
      expect(callLog().filter(call => call[0] !== '--version')).toEqual([[
        'logs', 'filter-log-events',
        '--log-group-name', 'g',
        '--filter-pattern=-INFO',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})

describe('shorthand-list の項目値', () => {
  /**
  shorthand なら構文として解釈される 4 文字。JSON 組み立てではただの文字として載る。
  */
  const SYNTAX_CHARACTERS: readonly string[] = [',', '=', '{', '}']

  it.each(SYNTAX_CHARACTERS)('通常の項目の値に構文の文字 %j を含む場合も、拒否せず JSON にエスケープして実行する', async (character) => {
    await explains('`aws_ec2_describe_instances` の引数の組み立てのテストです。shorthand で構文として解釈される文字を `filters` の名前へ含めた場合は、JSON の文字列として awscli へ渡されることを確認します。')
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('構文の文字を含む filters の名前で aws_ec2_describe_instances を呼ぶ', async () => callRaw('aws_ec2_describe_instances', {
      filters: [{ name: `instance-state-name${character}x`, values: ['running'] }],
    }))

    thenStepSync('拒否せず、JSON の文字列にして awscli へ渡す', () => {
      expect(result.isError).toBeUndefined()
      expect(callLog().filter(call => call[0] !== '--version')).toEqual([[
        'ec2', 'describe-instances',
        '--filters',
        JSON.stringify([{ Name: `instance-state-name${character}x`, Values: ['running'] }]),
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })

  it.each(SYNTAX_CHARACTERS)('配列の項目の値に構文の文字 %j を含む場合も、拒否せず JSON にエスケープして実行する', async (character) => {
    await explains('`aws_ec2_describe_instances` の引数の組み立てのテストです。shorthand で構文として解釈される文字を `values` へ含めた場合は、JSON の文字列として awscli へ渡されることを確認します。')
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('構文の文字を含む values で aws_ec2_describe_instances を呼ぶ', async () => callRaw('aws_ec2_describe_instances', {
      filters: [{ name: 'instance-state-name', values: [`running${character}x`] }],
    }))

    thenStepSync('拒否せず、JSON の文字列にして awscli へ渡す', () => {
      expect(result.isError).toBeUndefined()
      expect(callLog().filter(call => call[0] !== '--version')).toEqual([[
        'ec2', 'describe-instances',
        '--filters',
        JSON.stringify([{ Name: 'instance-state-name', Values: [`running${character}x`] }]),
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })

  it('項目の値が空文字の場合は、invalid-input として拒否する', async () => {
    await explains('`aws_ec2_describe_instances` の入力検証のテストです。`filters` の名前に空文字を指定した場合に、失敗の種類が `invalid-input` で、詳細に空であってはならない旨（`must not be empty`）が含まれることを確認します。')
    // 空文字は awscli が空値として解釈する。通常項目と list 項目の双方で弾く。
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('空文字の filters の名前で aws_ec2_describe_instances を呼ぶ', async () => callRaw('aws_ec2_describe_instances', {
      filters: [{ name: '', values: ['running'] }],
    }))

    thenStepSync('invalid-input と空であってはならない旨の詳細を返す', () => {
      const normal = assertIsError('aws_ec2_describe_instances', result)
      expect(normal['kind']).toBe('invalid-input')
      expect(normal['detail']).toContain('must not be empty')
    })
  })

  it('項目を 1 つも持たない要素を指定した場合は、invalid-input として拒否する', async () => {
    await explains('`aws_ecr_describe_images` の入力検証のテストです。`image_ids` に空のオブジェクトを指定した場合に、失敗の種類が `invalid-input` で、詳細に `image_ids` が含まれることを確認します。')
    // 空の要素を渡すと awscli が空トークンを受け取り、意図しない絞り込みになる。
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('空のオブジェクトを含む image_ids で aws_ecr_describe_images を呼ぶ', async () => callRaw('aws_ecr_describe_images', {
      repository_name: 'order-api',
      image_ids: [{}],
    }))

    thenStepSync('invalid-input と image_ids を示す詳細を返す', () => {
      const structured = assertIsError('aws_ecr_describe_images', result)
      expect(structured['kind']).toBe('invalid-input')
      expect(structured['detail']).toContain('image_ids')
    })
  })

  it('要素に宣言されていないキーを含む場合は、入力検証エラーになる', async () => {
    await explains('`aws_ec2_describe_instances` の入力検証のテストです。`filters` の要素に宣言されていない `Extra` を含めた場合に、ハンドラが実行される前に `Input validation error` で拒否され、awscli が起動されないことを確認します。')
    // 要素の型は z.strictObject で、JSON Schema の items.additionalProperties: false になる。
    // z.object だと余分なキーは削られるだけで、拒否の記録は残らない。
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('宣言されていないキーを含む filters で aws_ec2_describe_instances を呼ぶ', async () => callRaw('aws_ec2_describe_instances', {
      filters: [{ name: 'instance-state-name', values: ['running'], Extra: 'x' }],
    }))

    thenStepSync('ハンドラの前に入力検証エラーで拒否する', () => {
      const text = assertSchemaError(result)
      expect(text).toContain(INVALID_PARAMS_TEXT)
    })
  })

  it('配列の項目が空の配列の場合は、入力検証エラーになる', async () => {
    await explains('`aws_ec2_describe_instances` の入力検証のテストです。`filters` の要素の `values` に空の配列を指定した場合に、ハンドラが実行される前に `Input validation error` で拒否され、awscli が起動されないことを確認します。')
    // 要素の中の values は zod の minItems で落ちる（配列そのものの空とは層が違う）。
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('空の values を含む filters で aws_ec2_describe_instances を呼ぶ', async () => callRaw('aws_ec2_describe_instances', {
      filters: [{ name: 'instance-state-name', values: [] }],
    }))

    thenStepSync('ハンドラの前に入力検証エラーで拒否する', () => {
      const text = assertSchemaError(result)
      expect(text).toContain(INVALID_PARAMS_TEXT)
    })
  })

  it('空の配列を指定した場合は、そのオプションを付けずに実行する', async () => {
    await explains('`aws_ec2_describe_instances` の引数の組み立てのテストです。`filters` に空の配列を指定した場合に、エラーにならず、awscli の引数に `--filters` が含まれないことを確認します。')
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('空の配列の filters で aws_ec2_describe_instances を呼ぶ', async () => callRaw('aws_ec2_describe_instances', { filters: [] }))

    thenStepSync('拒否せず、--filters を付けずに awscli へ渡す', () => {
      expect(result.isError).toBeUndefined()
      expect(callLog().filter(call => call[0] !== '--version')).toEqual([[
        'ec2', 'describe-instances', '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})

describe('inputSchema 段階で落ちる違反', () => {
  it('not-allowed を返すのは Athena のクエリの判定だけで、ほかの拒否は invalid-input になる', async () => {
    await explains('失敗の種類の使い分けのテストです。Athena の変更系のクエリは `not-allowed`、`aws_s3_ls` の誤った `s3_uri` は `invalid-input` になることを確認します。')
    // 「許可リスト外 = not-allowed」ではない。許可リスト外はツールとして存在しないので
    // JSON-RPC エラー -32602 になり、not-allowed は公開済みツールの中で内容を見て拒否する場合にだけ出る。
    givenStepSync(GIVEN, () => client())
    const { notAllowedResult, invalidInputResult } = await whenStep('変更系のクエリで aws_athena_start_query_execution を、誤った s3_uri で aws_s3_ls を呼ぶ', async () => ({
      notAllowedResult: await callRaw(ATHENA, { query_string: 'DROP TABLE orders' }),
      invalidInputResult: await callRaw('aws_s3_ls', { s3_uri: '/var/data/' }),
    }))

    thenStepSync('Athena は not-allowed、aws_s3_ls は invalid-input を返す', () => {
      const notAllowed = assertIsError(ATHENA, notAllowedResult)
      const invalidInput = assertIsError('aws_s3_ls', invalidInputResult)
      expect(notAllowed['kind']).toBe('not-allowed')
      expect(invalidInput['kind']).toBe('invalid-input')
    })
  })
})

describe('許可リストの書式の規則', () => {
  it.for(TOOL_CASES.flatMap(({ name: tool, invalidFormats = [] }) => invalidFormats.map(row => ({ ...row, tool }))))('$name、invalid-input として拒否し、awscli を起動しない', async (row, context) => {
    await explains(`許可リストが定める入力の書式のテストです。「${row.name}」の入力を指定した場合に、失敗の種類が \`invalid-input\` になり、awscli が起動されないことを確認します。`)
    for (const id of row.ids) await verifies(context, id)
    givenStepSync(GIVEN, () => client())
    const result = await whenStep('書式に合わない入力でツールを呼ぶ', async () => callRaw(row.tool, row.args))

    thenStepSync('invalid-input で拒否し、awscli を起動しない', () => {
      const structured = assertIsError(row.tool, result)
      expect(structured['kind']).toBe('invalid-input')
    })
  })
})
