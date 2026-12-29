import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_lambda_list_event_source_mappings',
  minimal: {},
  full: {
    event_source_arn: 'arn:aws:sqs:ap-northeast-1:123456789012:q',
    function_name: 'fn',
    ...PAGING_FULL,
    ...COMMON_FULL,
  },
  required: [],
  invalid: { 'event_source_arn が数値': { event_source_arn: 1 } },
}
