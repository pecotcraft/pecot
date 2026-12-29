import type { InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_sso_login',
  minimal: {},
  full: { profile: 'dev-profile' },
  required: [],
  invalid: { 'profile が数値': { profile: 1 } },
}
