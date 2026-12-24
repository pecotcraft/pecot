import type { ToolCase } from './tool-case.js'

export const awsSqsListQueues: ToolCase = {
  name: 'aws_sqs_list_queues',
  minimalArguments: {},
  expectedArguments: ['sqs', 'list-queues', '--page-size', '1000', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
