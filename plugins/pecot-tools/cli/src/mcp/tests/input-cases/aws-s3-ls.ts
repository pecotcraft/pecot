import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_s3_ls',
  minimal: {},
  full: { s3_uri: 's3://bucket/prefix/', ...COMMON_FULL },
  required: [],
  invalid: { 's3_uri が数値': { s3_uri: 1 } },
}
