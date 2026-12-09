// 全 24 ツールの入力の受理・拒否を、SDK の検証層を通して固定する特性テスト。
//
// 本番の createMcpServer に、実ツール定義の handler だけを spy へ差し替えて渡す。awscli を
// 起こさずに inputSchema の検証・未知キーの除去・既定値の適用を全ツールで観測できる。
// SDK の版を替えても同じ表が通ることで、入力の受理・拒否が変わっていないことを示す。
//
// 拒否は 2 種類に分けて見る。スキーマ拒否は spy に届かず、未知ツールも spy に届かない。

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync, givenStep } from '../../../tests/_helpers/step.js'
import { verifies } from '../../../tests/_helpers/verifies.js'
import { toCallToolResult } from '../result.js'
import { allTools } from '../tools/index.js'
import {
  classifyCall,
  closeMcp,
  connectMcp,
  connectSpied,
  negotiatedVersionOf,
  PROTOCOL_ERAS,
  spyResultOf,
  type ProtocolEra,
  type SpiedMcp,
} from './_client.js'

type Arguments = Readonly<Record<string, unknown>>

interface ToolCase {
  readonly name: string
  /**
  必須だけを満たす最小の入力。
  */
  readonly minimal: Arguments
  /**
  最小の入力に対して spy が受け取るはずの値 (既定値が入る)。省略時は minimal と同じ。
  */
  readonly minimalReceived?: Arguments
  /**
  全パラメータを非既定値で指定した入力。spy にそのまま届く。
  */
  readonly full: Arguments
  /**
  欠落させると拒否される必須パラメータ。
  */
  readonly required: readonly string[]
  /**
  最小の入力へ重ねると拒否される上書き (型不一致・enum 外・範囲外)。
  */
  readonly invalid: Readonly<Record<string, Arguments>>
}

const COMMON_FULL: Arguments = { profile: 'dev-profile', region: 'ap-northeast-1' }
const PAGING_FULL: Arguments = { max_items: 10, starting_token: 'token-1' }
const ISO_START = '2026-09-01T00:00:00Z'
const ISO_END = '2026-09-02T00:00:00Z'

const TOOL_CASES: readonly ToolCase[] = [
  {
    name: 'aws_sso_login',
    minimal: {},
    full: { profile: 'dev-profile' },
    required: [],
    invalid: { 'profile が数値': { profile: 1 } },
  },
  {
    name: 'aws_sso_login_status',
    minimal: {},
    full: { profile: 'dev-profile' },
    required: [],
    invalid: { 'profile が数値': { profile: 1 } },
  },
  {
    name: 'aws_sts_get_caller_identity',
    minimal: {},
    full: { ...COMMON_FULL },
    required: [],
    invalid: { 'region が数値': { region: 1 } },
  },
  {
    name: 'aws_lambda_list_functions',
    minimal: {},
    full: { ...PAGING_FULL, ...COMMON_FULL },
    required: [],
    invalid: {
      'max_items が文字列': { max_items: '10' },
      'max_items が 0': { max_items: 0 },
      'max_items が小数': { max_items: 1.5 },
    },
  },
  {
    name: 'aws_lambda_get_function_configuration',
    minimal: { function_name: 'fn' },
    full: { function_name: 'fn', qualifier: '3', ...COMMON_FULL },
    required: ['function_name'],
    invalid: { 'function_name が数値': { function_name: 1 } },
  },
  {
    name: 'aws_lambda_list_event_source_mappings',
    minimal: {},
    full: {
      event_source_arn: 'arn:aws:sqs:ap-northeast-1:123456789012:q',
      function_name: 'fn',
      ...PAGING_FULL,
      ...COMMON_FULL,
    },
    required: [],
    invalid: { 'event_source_arn が数値': { event_source_arn: 1 } },
  },
  {
    name: 'aws_logs_describe_log_groups',
    minimal: {},
    full: { log_group_name_prefix: '/aws/lambda/', ...PAGING_FULL, ...COMMON_FULL },
    required: [],
    invalid: { 'log_group_name_prefix が数値': { log_group_name_prefix: 1 } },
  },
  {
    name: 'aws_logs_describe_log_streams',
    minimal: { log_group_name: 'g' },
    minimalReceived: { log_group_name: 'g', descending: false },
    full: {
      log_group_name: 'g',
      log_stream_name_prefix: 's',
      order_by: 'LastEventTime',
      descending: true,
      ...PAGING_FULL,
      ...COMMON_FULL,
    },
    required: ['log_group_name'],
    invalid: {
      'order_by が enum 外': { order_by: 'Name' },
      'descending が文字列': { descending: 'yes' },
    },
  },
  {
    name: 'aws_logs_get_log_events',
    minimal: { log_group_name: 'g', log_stream_name: 's' },
    minimalReceived: { log_group_name: 'g', log_stream_name: 's', start_from_head: false },
    full: {
      log_group_name: 'g',
      log_stream_name: 's',
      start_time: 1000,
      end_time: 2000,
      limit: 100,
      next_token: 'n',
      start_from_head: true,
      ...COMMON_FULL,
    },
    required: ['log_group_name', 'log_stream_name'],
    invalid: {
      'limit が小数': { limit: 1.5 },
      'limit が 0': { limit: 0 },
      'limit が上限超過': { limit: 10_001 },
      'start_time が文字列': { start_time: '1000' },
    },
  },
  {
    name: 'aws_logs_filter_log_events',
    minimal: { log_group_name: 'g' },
    full: {
      log_group_name: 'g',
      log_stream_names: ['a', 'b'],
      log_stream_name_prefix: 'p',
      filter_pattern: 'ERROR',
      start_time: 1000,
      end_time: 2000,
      ...PAGING_FULL,
      ...COMMON_FULL,
    },
    required: ['log_group_name'],
    invalid: {
      'log_stream_names が文字列': { log_stream_names: 'a' },
      'log_stream_names の要素が数値': { log_stream_names: [1] },
    },
  },
  {
    name: 'aws_cloudwatch_get_metric_statistics',
    minimal: {
      namespace: 'AWS/SQS',
      metric_name: 'NumberOfMessagesSent',
      start_time: ISO_START,
      end_time: ISO_END,
      period: 60,
      statistics: ['Average'],
    },
    full: {
      namespace: 'AWS/SQS',
      metric_name: 'NumberOfMessagesSent',
      dimensions: [{ name: 'QueueName', value: 'q' }],
      start_time: ISO_START,
      end_time: ISO_END,
      period: 300,
      statistics: ['SampleCount', 'Average', 'Sum', 'Minimum', 'Maximum'],
      unit: 'Seconds',
      ...COMMON_FULL,
    },
    required: ['namespace', 'metric_name', 'start_time', 'end_time', 'period', 'statistics'],
    invalid: {
      'period が文字列': { period: '60' },
      'period が 0': { period: 0 },
      'statistics が空': { statistics: [] },
      'statistics が 6 件': { statistics: ['Average', 'Sum', 'Minimum', 'Maximum', 'SampleCount', 'Sum'] },
      'statistics が enum 外': { statistics: ['p99'] },
      'unit が enum 外': { unit: 'Furlongs' },
      'dimensions が 31 件': {
        dimensions: Array.from({ length: 31 }, (_unused, index) => ({ name: `n${String(index)}`, value: 'v' })),
      },
      'dimensions の要素に name が無い': { dimensions: [{ value: 'v' }] },
    },
  },
  {
    name: 'aws_sqs_list_queues',
    minimal: {},
    full: { queue_name_prefix: 'q-', ...PAGING_FULL, ...COMMON_FULL },
    required: [],
    invalid: { 'queue_name_prefix が数値': { queue_name_prefix: 1 } },
  },
  {
    name: 'aws_sqs_get_queue_attributes',
    minimal: { queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/q' },
    minimalReceived: {
      queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/q',
      attribute_names: ['All'],
    },
    full: {
      queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/q',
      attribute_names: ['ApproximateNumberOfMessages', 'VisibilityTimeout'],
      ...COMMON_FULL,
    },
    required: ['queue_url'],
    invalid: { 'attribute_names が文字列': { attribute_names: 'All' } },
  },
  {
    name: 'aws_athena_start_query_execution',
    minimal: { query_string: 'SELECT 1' },
    full: {
      query_string: 'SELECT 1',
      work_group: 'primary',
      database: 'db',
      catalog: 'AwsDataCatalog',
      output_location: 's3://bucket/prefix/',
      ...COMMON_FULL,
    },
    required: ['query_string'],
    invalid: { 'query_string が数値': { query_string: 1 } },
  },
  {
    name: 'aws_athena_get_query_execution',
    minimal: { query_execution_id: 'id-1' },
    full: { query_execution_id: 'id-1', ...COMMON_FULL },
    required: ['query_execution_id'],
    invalid: { 'query_execution_id が数値': { query_execution_id: 1 } },
  },
  {
    name: 'aws_athena_get_query_results',
    minimal: { query_execution_id: 'id-1' },
    full: { query_execution_id: 'id-1', ...PAGING_FULL, ...COMMON_FULL },
    required: ['query_execution_id'],
    invalid: { 'max_items が文字列': { max_items: '10' } },
  },
  {
    name: 'aws_s3_ls',
    minimal: {},
    full: { s3_uri: 's3://bucket/prefix/', ...COMMON_FULL },
    required: [],
    invalid: { 's3_uri が数値': { s3_uri: 1 } },
  },
  {
    name: 'aws_rds_describe_events',
    minimal: {},
    full: {
      source_identifier: 'db-1',
      source_type: 'db-instance',
      start_time: ISO_START,
      end_time: ISO_END,
      duration: 60,
      event_categories: ['availability', 'failover'],
      ...PAGING_FULL,
      ...COMMON_FULL,
    },
    required: [],
    invalid: {
      'source_type が enum 外': { source_type: 'db-nothing' },
      'duration が 0': { duration: 0 },
      'event_categories が空': { event_categories: [] },
    },
  },
  {
    name: 'aws_rds_describe_db_clusters',
    minimal: {},
    full: { db_cluster_identifier: 'cluster-1', ...PAGING_FULL, ...COMMON_FULL },
    required: [],
    invalid: { 'db_cluster_identifier が数値': { db_cluster_identifier: 1 } },
  },
  {
    name: 'aws_rds_describe_db_instances',
    minimal: {},
    full: { db_instance_identifier: 'db-1', ...PAGING_FULL, ...COMMON_FULL },
    required: [],
    invalid: { 'db_instance_identifier が数値': { db_instance_identifier: 1 } },
  },
  {
    name: 'aws_scheduler_list_schedules',
    minimal: {},
    full: { group_name: 'default', name_prefix: 'nightly-', state: 'ENABLED', ...PAGING_FULL, ...COMMON_FULL },
    required: [],
    invalid: { 'state が enum 外': { state: 'enabled' } },
  },
  {
    name: 'aws_scheduler_get_schedule',
    minimal: { name: 'nightly' },
    full: { name: 'nightly', group_name: 'default', ...COMMON_FULL },
    required: ['name'],
    invalid: { 'name が数値': { name: 1 } },
  },
  {
    name: 'aws_ecr_describe_images',
    minimal: { repository_name: 'repo' },
    full: {
      repository_name: 'repo',
      registry_id: '123456789012',
      image_ids: [{ image_tag: 'latest', image_digest: 'sha256:abc' }],
      tag_status: 'TAGGED',
      ...PAGING_FULL,
      ...COMMON_FULL,
    },
    required: ['repository_name'],
    invalid: {
      'tag_status が enum 外': { tag_status: 'MAYBE' },
      'image_ids が 101 件': { image_ids: Array.from({ length: 101 }, () => ({ image_tag: 't' })) },
    },
  },
  {
    name: 'aws_ec2_describe_instances',
    minimal: {},
    full: {
      instance_ids: ['i-0123456789abcdef0'],
      filters: [{ name: 'instance-state-name', values: ['running'] }],
      ...PAGING_FULL,
      ...COMMON_FULL,
    },
    required: [],
    invalid: {
      'instance_ids が空': { instance_ids: [] },
      'filters の values が空': { filters: [{ name: 'tag:Name', values: [] }] },
    },
  },
]

/**
SSO の 2 件は region を持たない (profile のみ)。
*/
const SSO_NAMES: ReadonlySet<string> = new Set(['aws_sso_login', 'aws_sso_login_status'])

/**
要素が strictObject のパラメータ。宣言外のキーを持つ要素は拒否される。
*/
const STRICT_ELEMENT_CASES: readonly { readonly tool: string, readonly args: Arguments, readonly ids: readonly string[] }[] = [
  {
    tool: 'aws_ec2_describe_instances',
    args: { filters: [{ name: 'tag:Name', values: ['web'], extra: 1 }] },
    ids: ['PT-COMMON-03', 'PT-AWS-EC2-DESCRIBE-INSTANCES-02'],
  },
  {
    tool: 'aws_cloudwatch_get_metric_statistics',
    args: {
      namespace: 'AWS/SQS',
      metric_name: 'm',
      start_time: ISO_START,
      end_time: ISO_END,
      period: 60,
      statistics: ['Sum'],
      dimensions: [{ name: 'QueueName', value: 'q', extra: 1 }],
    },
    ids: ['PT-COMMON-03', 'PT-AWS-CLOUDWATCH-GET-METRIC-STATISTICS-03'],
  },
  {
    tool: 'aws_ecr_describe_images',
    args: { repository_name: 'repo', image_ids: [{ image_tag: 'latest', extra: 1 }] },
    ids: ['PT-COMMON-03'],
  },
]

function toolCaseNames(): string[] {
  return TOOL_CASES.map(item => item.name)
}

describe.each(PROTOCOL_ERAS)('input-acceptance (全ツールの入力の受理・拒否) [%s]', (era: ProtocolEra) => {
  let mcp: SpiedMcp

  beforeAll(async () => {
    mcp = await connectSpied(era)
  })

  afterAll(async () => {
    await closeMcp(mcp)
  })

  it('クライアントは、期待したプロトコルの版で接続する', async () => {
    await explains('MCP のクライアントとサーバの接続のテストです。接続した場合に、ネゴシエーションしたプロトコルの版が、テストの対象の版と一致することを確認します。')
    const client = givenStepSync('MCP のサーバにつないである', () => mcp.client)
    const negotiated = whenStepSync('ネゴシエーションしたプロトコルの版を取り出す', () => client.getNegotiatedProtocolVersion())

    thenStepSync('ネゴシエーションした版が、テストの対象の版と一致する', () => {
      expect(negotiated).toBe(negotiatedVersionOf(era))
    })
  })

  it('テストの表のツール名は、公開しているツールの全件と、過不足なく一致する', async () => {
    await explains('このテストの入力の表のテストです。表のツール名が、サーバが公開する 24 件のツールの名前と同じ順序で一致することを確認します。')
    const caseNames = givenStepSync('テストの入力の表がある', () => toolCaseNames())
    const published = whenStepSync('公開しているツール名を集める', () => allTools().map(tool => tool.name))

    thenStepSync('表のツール名が、公開しているツール名と同じ順序で過不足なく一致する', () => {
      expect(caseNames).toEqual(published)
      expect(TOOL_CASES).toHaveLength(24)
    })
  })

  describe.each(TOOL_CASES)('$name', (toolCase) => {
    it('必須の入力だけを渡すと受け付け、既定値を補って handler へ渡す', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。必須の入力だけを渡した場合に、入力を受け付け、既定値を補った引数が handler に 1 回だけ渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('必須の入力だけでツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, toolCase.minimal))

      thenStepSync('入力を受け付け、既定値を補った引数が handler に 1 回だけ渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([
          { name: toolCase.name, arguments: toolCase.minimalReceived ?? toolCase.minimal },
        ])
      })
    })

    it('すべてのパラメータを指定した入力を受け付け、そのまま handler へ渡す', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。すべてのパラメータを既定値以外の値で指定した場合に、入力を受け付け、指定した値のまま handler に 1 回だけ渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('すべてのパラメータを指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, toolCase.full))

      thenStepSync('入力を受け付け、指定した値のまま handler に 1 回だけ渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([{ name: toolCase.name, arguments: toolCase.full }])
      })
    })

    it('最上位に宣言していないプロパティを渡すと、受け付けたうえで取り除き、handler へ渡さない', async (context) => {
      await verifies(context, 'PT-COMMON-02')
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。最小の入力に `unexpected_key` を加えた場合に、入力を受け付け、そのキーを取り除いた引数だけが handler に渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('宣言していないプロパティを加えてツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, unexpected_key: 'x' }))

      thenStepSync('入力を受け付け、宣言していないプロパティを取り除いた引数だけが handler に渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([
          { name: toolCase.name, arguments: toolCase.minimalReceived ?? toolCase.minimal },
        ])
      })
    })

    it.each(toolCase.required)('必須の入力 %s が指定されていないと、拒否する', async (missing) => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。必須のパラメータを 1 つ欠いた入力を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const rest = Object.fromEntries(Object.entries(toolCase.minimal).filter(([key]) => key !== missing))
      const outcome = await whenStep('必須のパラメータを 1 つ欠いてツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, rest))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })

    it.each(Object.entries(toolCase.invalid))('%s の入力を、スキーマの検証で拒否する', async (_label, override) => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。型の不一致、`enum` の範囲外、数値の範囲外などの不正な値を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('不正な値を指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, ...override }))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })

    it('profile の書式に合わない値を渡すと、拒否する', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。`profile` に `bad profile!` を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('書式に合わない profile を指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, profile: 'bad profile!' }))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe.each(TOOL_CASES.filter(item => !SSO_NAMES.has(item.name)))('$name の region', (toolCase) => {
    it('region の書式に合わない値を渡すと、拒否する', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。`region` に `Tokyo` を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('書式に合わない region を指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, region: 'Tokyo' }))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe.each(TOOL_CASES.filter(item => SSO_NAMES.has(item.name)))('$name の region', (toolCase) => {
    it('SSO のツールに region を渡すと、受け付けたうえで取り除き、handler へ渡さない', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。SSO のツールは `region` を宣言していないため、`region` を渡した場合に、入力を受け付け、`region` を取り除いた引数だけが handler に渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('region を指定して SSO のツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, region: 'Tokyo' }))

      thenStepSync('入力を受け付け、region を取り除いた引数だけが handler に渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([
          { name: toolCase.name, arguments: toolCase.minimalReceived ?? toolCase.minimal },
        ])
      })
    })
  })

  describe('strictObject 要素の宣言外キー', () => {
    it.for(STRICT_ELEMENT_CASES)('ツール $tool は、配列の要素に宣言していないキーがある入力を拒否する', async ({ tool, args, ids }, context) => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。配列の要素のオブジェクトに `extra` のような宣言していないキーを含めた場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      for (const id of ids) await verifies(context, id)
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('宣言していないキーを含む要素でツールを呼び出す', async () => classifyCall(mcp.client, tool, args))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe('未知ツール', () => {
    it('存在しないツール名を呼び出すと、スキーマの拒否とは別の形で拒否し、handler へ渡さない', async (context) => {
      await verifies(context, 'PT-COMMON-04')
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。存在しない `aws_nothing_here` を呼び出した場合に、未知のツールとして拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('存在しないツール名を呼び出す', async () => classifyCall(mcp.client, 'aws_nothing_here', {}))

      thenStepSync('未知のツールとして拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('unknown-tool')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe('結果の outputSchema 検証', () => {
    it('成功の結果は、出力スキーマの検証を通ってクライアントへ届く', async () => {
      await explains('結果の出力スキーマの検証のテストです。`aws_sts_get_caller_identity` を呼び出した場合に、`isError` が未設定で、`structuredContent` が handler の結果と一致することを確認します。')
      const client = givenStepSync('MCP のサーバにつないであり、handler が成功の結果を返す', () => mcp.client)
      const called = await whenStep('MCP で aws_sts_get_caller_identity を呼び出す', async () => {
        return client.callTool({ name: 'aws_sts_get_caller_identity', arguments: {} })
      })

      thenStepSync('isError が未設定で、structuredContent が handler の結果と一致する', () => {
        expect(called.isError).toBeUndefined()
        expect(called.structuredContent).toEqual(toCallToolResult(spyResultOf('aws_sts_get_caller_identity')).structuredContent)
      })
    })

    it.for(TOOL_CASES)('ツール $name の成功の結果に宣言していない項目があると、Output validation error で拒否する', async ({ name, minimal }) => {
      await explains('結果の出力スキーマの検証のテストです。宣言していない項目を含む成功の結果を handler が返した場合は、`isError` が真で、内容に `Output validation error` を含むことを確認します。')
      const tool = allTools().find(item => item.name === name)
      if (tool === undefined) throw new Error(`${name} が公開されていません`)
      const extra = toCallToolResult({ ok: true, data: { undeclared: 1 }, message: 'extra' })
      const violating = await givenStep('宣言していない項目を返す handler の MCP のサーバにつないである', async () => {
        return connectMcp([{ ...tool, handler: () => Promise.resolve(extra) }], { era })
      })
      try {
        const called = await whenStep('MCP でツールを呼び出す', async () => violating.client.callTool({ name, arguments: { ...minimal } }))

        thenStepSync('isError が真で、内容に Output validation error を含む', () => {
          expect(called.isError).toBe(true)
          expect(JSON.stringify(called.content)).toContain('Output validation error')
        })
      }
      finally {
        await closeMcp(violating)
      }
    })

    it('失敗の結果も、出力スキーマの検証を通ってクライアントへ届く', async () => {
      await explains('結果の出力スキーマの検証のテストです。`kind` と `detail` を持つ失敗の結果を handler が返した場合に、`isError` が真で、`structuredContent` が handler の結果と一致することを確認します。')
      const failure = toCallToolResult({
        ok: false,
        kind: 'permission-denied',
        detail: '権限が不足しています',
        data: { log: 'AccessDenied' },
      })
      const sts = allTools().find(tool => tool.name === 'aws_sts_get_caller_identity')
      if (sts === undefined) throw new Error('aws_sts_get_caller_identity が公開されていません')
      const failing = await givenStep('失敗の結果を返す handler の MCP のサーバにつないである', async () => {
        return connectMcp([{ ...sts, handler: () => Promise.resolve(failure) }], { era })
      })
      try {
        const called = await whenStep('MCP で aws_sts_get_caller_identity を呼び出す', async () => failing.client.callTool({ name: sts.name, arguments: {} }))

        thenStepSync('isError が真で、structuredContent が handler の結果と一致する', () => {
          expect(called.isError).toBe(true)
          expect(called.structuredContent).toEqual(failure.structuredContent)
        })
      }
      finally {
        await closeMcp(failing)
      }
    })

    it('出力スキーマに違反する structuredContent は、拒否する', async () => {
      await explains('結果の出力スキーマの検証のテストです。型が合わない `log` を含む結果を handler が返した場合は、`isError` が真になり、内容に `Output validation error` を含むことを確認します。')
      const sts = allTools().find(tool => tool.name === 'aws_sts_get_caller_identity')
      if (sts === undefined) throw new Error('aws_sts_get_caller_identity が公開されていません')
      const violating = await givenStep('出力スキーマに違反する結果を返す handler の MCP のサーバにつないである', async () => {
        return connectMcp([{
          ...sts,
          handler: () => Promise.resolve({ content: [], structuredContent: { log: 1 } }),
        }], { era })
      })
      try {
        const called = await whenStep('MCP で aws_sts_get_caller_identity を呼び出す', async () => violating.client.callTool({ name: sts.name, arguments: {} }))

        thenStepSync('isError が真で、内容に Output validation error を含む', () => {
          expect(called.isError).toBe(true)
          expect(JSON.stringify(called.content)).toContain('Output validation error')
        })
      }
      finally {
        await closeMcp(violating)
      }
    })
  })
})
