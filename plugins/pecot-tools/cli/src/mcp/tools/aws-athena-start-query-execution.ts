// 静的宣言でクエリを縛れないため、実行前拒否で参照専用以外を落とす。

import { z } from 'zod'

import { NO_NARROWING_INPUT, type AllowlistEntry } from '../../domain/allowlist.js'
import { classifyAthenaQuery } from '../../domain/athena-query.js'
import { allowlistedTool, COMMON_INPUT_SHAPE, type PreExecutionRejection } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
`athena start-query-execution`。`database` / `catalog` / `output_location` は、ここで shorthand に組み立てて渡す。
利用者に shorthand を書かせると、宣言外のキー（`ExpectedBucketOwner` 等）を混ぜられるため。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_athena_start_query_execution',
  service: 'athena',
  subcommand: 'start-query-execution',
  kind: 'execute',
  jsonOutput: true,
  pagination: 'none',
  inputs: [
    { name: 'query_string', kind: 'string', required: true, awsFlag: '--query-string' },
    { name: 'work_group', kind: 'string', required: false, awsFlag: '--work-group' },
    { name: 'database', kind: 'string', required: false },
    { name: 'catalog', kind: 'string', required: false },
    { name: 'output_location', kind: 'string', required: false, pattern: /^s3:\/\// },
    {
      name: 'query_execution_context',
      kind: 'shorthand',
      required: false,
      awsFlag: '--query-execution-context',
      parts: [{ key: 'Database', from: 'database' }, { key: 'Catalog', from: 'catalog' }],
    },
    {
      name: 'result_configuration',
      kind: 'shorthand',
      required: false,
      awsFlag: '--result-configuration',
      parts: [{ key: 'OutputLocation', from: 'output_location', allowsEquals: true }],
    },
  ],
  truncationAdvice: NO_NARROWING_INPUT,
}

/**
参照専用でないクエリを not-allowed で落とす。文字列でなければ undefined を返し、必須入力の検証へ委ねる。
*/
function rejectNonReadOnlyQuery(
  arguments_: Readonly<Record<string, unknown>>,
): PreExecutionRejection | undefined {
  const query = arguments_['query_string']
  if (typeof query !== 'string') return undefined

  const classified = classifyAthenaQuery(query)
  return classified.allowed
    ? undefined
    : { kind: 'not-allowed', message: classified.message }
}

/**
catalog の単独指定を invalid-input で落とす。仕様は「database と併用」で、Database 無しを Athena API が受けるかは未確認。
*/
function rejectCatalogWithoutDatabase(
  arguments_: Readonly<Record<string, unknown>>,
): PreExecutionRejection | undefined {
  if ((typeof arguments_['catalog'] !== 'string') || (typeof arguments_['database'] === 'string')) return undefined

  return {
    kind: 'invalid-input',
    message: 'Specify catalog together with database',
  }
}

/**
start-query-execution の実行前拒否。クエリ内容 → catalog の順に見る。
*/
function rejectStartQueryExecution(
  arguments_: Readonly<Record<string, unknown>>,
): PreExecutionRejection | undefined {
  return rejectNonReadOnlyQuery(arguments_) ?? rejectCatalogWithoutDatabase(arguments_)
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 140,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Start Athena query',
    description: 'Starts a read-only query (SELECT / WITH / SHOW / DESCRIBE / EXPLAIN) and returns query_execution_id. Mutating queries and multiple statements are rejected before running. Wait for completion with aws_athena_get_query_execution, then fetch results with aws_athena_get_query_results',
    inputSchema: z.object({
      query_string: z.string().describe('Read-only query to run. Give a single statement that starts with SELECT / WITH / SHOW / DESCRIBE / EXPLAIN (no enclosing parentheses)'),
      work_group: z.string().optional().describe('Workgroup name'),
      database: z.string().optional().describe('Default database name'),
      catalog: z.string().optional().describe('Data catalog name. Specify together with database (not on its own)'),
      output_location: z.string().optional().describe('Output location for results (starts with s3://)'),
      ...COMMON_INPUT_SHAPE,
    }),
    reject: rejectStartQueryExecution,
    responseShape: {
      QueryExecutionId: z.string().describe('ID of the started query (Athena StartQueryExecution response)'),
    },
  }, options),
}
