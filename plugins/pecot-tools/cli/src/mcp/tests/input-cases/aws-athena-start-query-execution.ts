import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_athena_start_query_execution',
  minimal: { query_string: 'SELECT 1' },
  full: {
    query_string: 'SELECT 1',
    work_group: 'primary',
    database: 'db',
    catalog: 'AwsDataCatalog',
    output_location: 's3://bucket/prefix/',
    ...COMMON_FULL,
  },
  required: ['query_string'],
  invalid: { 'query_string が数値': { query_string: 1 } },
}
