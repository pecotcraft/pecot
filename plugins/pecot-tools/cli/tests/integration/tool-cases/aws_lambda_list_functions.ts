import type { ToolCase } from './tool-case.js'

export const awsLambdaListFunctions: ToolCase = {
  name: 'aws_lambda_list_functions',
  minimalArguments: {},
  expectedArguments: ['lambda', 'list-functions', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
