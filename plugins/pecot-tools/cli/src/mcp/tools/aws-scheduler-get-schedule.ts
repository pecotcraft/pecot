import { z } from 'zod'

import { NO_NARROWING_INPUT, type AllowlistEntry } from '../../domain/allowlist.js'
import {
  allowlistedTool,
  awsObject,
  awsTimestamp,
  COMMON_INPUT_SHAPE,
  type ResponseShape,
} from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_scheduler_get_schedule',
  service: 'scheduler',
  subcommand: 'get-schedule',
  kind: 'read',
  jsonOutput: true,
  pagination: 'none',
  inputs: [
    { name: 'name', kind: 'string', required: true, awsFlag: '--name' },
    { name: 'group_name', kind: 'string', required: false, awsFlag: '--group-name' },
  ],
  truncationAdvice: NO_NARROWING_INPUT,
}

function schedule(description: string): string {
  return `${description} (EventBridge Scheduler GetSchedule response)`
}

/**
GetSchedule の応答の最上位のキー。
*/
const GET_SCHEDULE_RESPONSE: ResponseShape = {
  ActionAfterCompletion: z.string().describe(schedule('Action after the schedule completes (NONE or DELETE)')),
  Arn: z.string().describe(schedule('Schedule ARN')),
  CreationDate: awsTimestamp(schedule('Creation time')),
  Description: z.string().describe(schedule('Schedule description')),
  EndDate: awsTimestamp(schedule('Time before which the schedule can invoke its target')),
  FlexibleTimeWindow: awsObject(schedule('FlexibleTimeWindow object')),
  GroupName: z.string().describe(schedule('Schedule group name')),
  KmsKeyArn: z.string().describe(schedule('Customer managed KMS key ARN')),
  LastModificationDate: awsTimestamp(schedule('Last modification time')),
  Name: z.string().describe(schedule('Schedule name')),
  ScheduleExpression: z.string().describe(schedule('Schedule expression (at, rate, or cron)')),
  ScheduleExpressionTimezone: z.string().describe(schedule('Timezone of the schedule expression')),
  StartDate: awsTimestamp(schedule('Time after which the schedule can invoke its target')),
  State: z.string().describe(schedule('ENABLED or DISABLED')),
  Target: awsObject(schedule('Target object')),
}

/**
単体取得の対象になるスケジュールグループ名。
*/
const GET_GROUP_NAME_INPUT = z.string().optional()
  .describe('Schedule group name. If omitted, the default group is used')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 220,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get schedule details',
    description: 'Returns the schedule expression (ScheduleExpression), timezone, target, and state of one schedule',
    inputSchema: z.object({
      name: z.string().describe('Schedule name'),
      group_name: GET_GROUP_NAME_INPUT,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: GET_SCHEDULE_RESPONSE,
  }, options),
}
