import type { ToolCase } from './tool-case.js'

export const awsAthenaStartQueryExecution: ToolCase = {
  name: 'aws_athena_start_query_execution',
  minimalArguments: { query_string: 'SELECT order_id FROM orders LIMIT 10' },
  expectedArguments: [
    'athena', 'start-query-execution',
    '--query-string', 'SELECT order_id FROM orders LIMIT 10',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: [],
}
