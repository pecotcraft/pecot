import { z } from 'zod'

import type { AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, COMMON_INPUT_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
`s3 ls`。高レベルコマンドで JSON 出力を持たないため jsonOutput は false。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_s3_ls',
  service: 's3',
  subcommand: 'ls',
  kind: 'read',
  jsonOutput: false,
  pagination: 'none',
  inputs: [
    { name: 's3_uri', kind: 's3-list-uri', required: false, positional: 0 },
  ],
  // キーを指定して一致するものが無いときの終了コード（awscli の ListCommand の _check_no_objects）
  emptyResultExitCode: 1,
  truncationAdvice: {
    inputs: ['s3_uri'],
    message: 'Specify a longer prefix in s3_uri.',
  },
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 170,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List S3 contents',
    description: 'Lists the entries directly under a bucket or prefix. Omit s3_uri to list buckets. The command has no JSON output, so results are returned per line in lines',
    inputSchema: z.object({
      s3_uri: z.string().optional().describe('Target to list (s3://bucket or s3://bucket/prefix/). If omitted, lists buckets'),
      ...COMMON_INPUT_SHAPE,
    }),
  }, options),
}
