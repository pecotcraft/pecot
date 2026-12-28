import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_sqs_list_queues',
  minimal: {},
  full: { queue_name_prefix: 'q-', ...PAGING_FULL, ...COMMON_FULL },
  required: [],
  invalid: { 'queue_name_prefix が数値': { queue_name_prefix: 1 } },
}
