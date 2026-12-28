import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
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
}
