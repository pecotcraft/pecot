import type { ToolCase } from './tool-case.js'

export const awsLambdaGetFunctionConfiguration: ToolCase = {
  name: 'aws_lambda_get_function_configuration',
  minimalArguments: { function_name: 'order-notifier' },
  expectedArguments: [
    'lambda', 'get-function-configuration',
    '--function-name', 'order-notifier',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: [],
  replacedItems: { Environment: { Variables: { LOG_LEVEL: '[redacted]' } } },
}
