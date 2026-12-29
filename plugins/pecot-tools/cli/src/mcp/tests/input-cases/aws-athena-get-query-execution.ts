import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_athena_get_query_execution',
  minimal: { query_execution_id: 'id-1' },
  full: { query_execution_id: 'id-1', ...COMMON_FULL },
  required: ['query_execution_id'],
  invalid: { 'query_execution_id が数値': { query_execution_id: 1 } },
}
