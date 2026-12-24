import type { ToolCase } from './tool-case.js'

export const awsAthenaGetQueryExecution: ToolCase = {
  name: 'aws_athena_get_query_execution',
  minimalArguments: { query_execution_id: 'b1c2d3e4' },
  expectedArguments: [
    'athena', 'get-query-execution',
    '--query-execution-id', 'b1c2d3e4',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: [],
}
