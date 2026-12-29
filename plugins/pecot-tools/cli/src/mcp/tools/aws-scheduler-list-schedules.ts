import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_scheduler_list_schedules',
  service: 'scheduler',
  subcommand: 'list-schedules',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'group_name', kind: 'string', required: false, awsFlag: '--group-name' },
    { name: 'name_prefix', kind: 'string', required: false, awsFlag: '--name-prefix' },
    {
      name: 'state',
      kind: 'enum',
      required: false,
      awsFlag: '--state',
      values: ['ENABLED', 'DISABLED'],
    },
    ...MAX_ITEMS_INPUTS,
  ],
}

/**
一覧の絞り込みに使うスケジュールグループ名。未指定なら全グループが対象で、get-schedule の default とは意味が違う。
*/
const LIST_GROUP_NAME_INPUT = z.string().optional()
  .describe('Schedule group name to filter by. If omitted, lists all groups')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 210,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List schedules',
    description: 'Lists EventBridge Scheduler schedules. Get details (expression, target) with aws_scheduler_get_schedule',
    inputSchema: z.object({
      group_name: LIST_GROUP_NAME_INPUT,
      name_prefix: z.string().optional().describe('Schedule name prefix'),
      state: z.enum(['ENABLED', 'DISABLED']).optional().describe('State to filter by'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      Schedules: awsObjects('ScheduleSummary objects of the EventBridge Scheduler ListSchedules response'),
    },
    responseRequired: ['Schedules'],
  }, options),
}
