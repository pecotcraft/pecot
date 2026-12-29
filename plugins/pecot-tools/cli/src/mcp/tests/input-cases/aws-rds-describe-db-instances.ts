import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_rds_describe_db_instances',
  minimal: {},
  full: { db_instance_identifier: 'db-1', ...PAGING_FULL, ...COMMON_FULL },
  required: [],
  invalid: { 'db_instance_identifier が数値': { db_instance_identifier: 1 } },
}
