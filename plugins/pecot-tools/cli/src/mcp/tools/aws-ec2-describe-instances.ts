import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
`ec2 describe-instances`。`--dry-run` と `--include-managed-resources` は公開しない。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_ec2_describe_instances',
  service: 'ec2',
  subcommand: 'describe-instances',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    {
      name: 'instance_ids',
      kind: 'string-list',
      required: false,
      awsFlag: '--instance-ids',
      pattern: /^i-[0-9a-f]+$/,
    },
    {
      name: 'filters',
      kind: 'shorthand-list',
      required: false,
      awsFlag: '--filters',
      elements: [
        { key: 'Name', field: 'name' },
        { key: 'Values', field: 'values', list: true },
      ],
    },
    ...MAX_ITEMS_INPUTS,
  ],
}

/**
絞り込み条件 1 件。`values` のいずれかに一致すれば対象になる。strictObject は宣言外のキーを SDK に拒否させるため。
*/
const FILTER_ELEMENT = z.strictObject({
  name: z.string().describe('Filter name (e.g. instance-state-name, tag:Name)'),
  values: z.array(z.string()).min(1).describe('Values; an instance matches if any one matches'),
})

const INSTANCE_IDS_INPUT = z.array(z.string()).min(1).optional().describe('Instance IDs to get (i-... form)')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 240,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List EC2 instances',
    description: 'Returns instance state, type, tags, and network configuration. Output is large, so narrow it with max_items or filters',
    inputSchema: z.object({
      instance_ids: INSTANCE_IDS_INPUT,
      filters: z.array(FILTER_ELEMENT).optional().describe('Filter conditions. With several, only instances matching all are returned'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      Reservations: awsObjects('Reservation objects of the EC2 DescribeInstances response'),
    },
  }, options),
}
