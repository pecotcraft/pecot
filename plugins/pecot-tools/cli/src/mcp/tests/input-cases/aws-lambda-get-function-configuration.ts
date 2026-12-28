import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_lambda_get_function_configuration',
  minimal: { function_name: 'fn' },
  full: { function_name: 'fn', qualifier: '3', ...COMMON_FULL },
  required: ['function_name'],
  invalid: { 'function_name が数値': { function_name: 1 } },
}
