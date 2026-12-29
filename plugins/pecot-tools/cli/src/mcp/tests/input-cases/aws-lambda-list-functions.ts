import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_lambda_list_functions',
  minimal: {},
  full: { ...PAGING_FULL, ...COMMON_FULL },
  required: [],
  invalid: {
    'max_items が文字列': { max_items: '10' },
    'max_items が 0': { max_items: 0 },
    'max_items が小数': { max_items: 1.5 },
  },
}
