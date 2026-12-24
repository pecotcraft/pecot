import type { ToolCase } from './tool-case.js'

export const awsSchedulerGetSchedule: ToolCase = {
  name: 'aws_scheduler_get_schedule',
  minimalArguments: { name: 'order-digest' },
  expectedArguments: [
    'scheduler', 'get-schedule',
    '--name', 'order-digest',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: [],
}
