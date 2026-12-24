import type { ToolCase } from './tool-case.js'

export const awsAthenaGetQueryResults: ToolCase = {
  name: 'aws_athena_get_query_results',
  minimalArguments: { query_execution_id: 'b1c2d3e4' },
  expectedArguments: [
    'athena', 'get-query-results',
    '--query-execution-id', 'b1c2d3e4',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: [],
  pagination: { ids: [] },
}
