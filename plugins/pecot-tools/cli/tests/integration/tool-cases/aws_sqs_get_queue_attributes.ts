import type { ToolCase } from './tool-case.js'

export const awsSqsGetQueueAttributes: ToolCase = {
  name: 'aws_sqs_get_queue_attributes',
  minimalArguments: {
    queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/order-events',
  },
  expectedArguments: [
    'sqs', 'get-queue-attributes',
    '--queue-url', 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/order-events',
    '--attribute-names', 'All',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: [],
}
