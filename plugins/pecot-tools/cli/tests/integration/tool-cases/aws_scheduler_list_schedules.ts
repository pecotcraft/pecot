import type { ToolCase } from './tool-case.js'

export const awsSchedulerListSchedules: ToolCase = {
  name: 'aws_scheduler_list_schedules',
  minimalArguments: {},
  expectedArguments: ['scheduler', 'list-schedules', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [], fixture: 'paginated-schedules' },
}
