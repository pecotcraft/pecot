import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_sts_get_caller_identity',
  minimal: {},
  full: { ...COMMON_FULL },
  required: [],
  invalid: { 'region が数値': { region: 1 } },
}
