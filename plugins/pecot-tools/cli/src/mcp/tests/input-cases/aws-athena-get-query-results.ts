import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_athena_get_query_results',
  minimal: { query_execution_id: 'id-1' },
  full: { query_execution_id: 'id-1', ...PAGING_FULL, ...COMMON_FULL },
  required: ['query_execution_id'],
  invalid: { 'max_items が文字列': { max_items: '10' } },
}
