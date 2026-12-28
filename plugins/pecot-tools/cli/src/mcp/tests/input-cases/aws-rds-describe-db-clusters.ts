import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_rds_describe_db_clusters',
  minimal: {},
  full: { db_cluster_identifier: 'cluster-1', ...PAGING_FULL, ...COMMON_FULL },
  required: [],
  invalid: { 'db_cluster_identifier が数値': { db_cluster_identifier: 1 } },
}
