import type { ToolCase } from './tool-case.js'

export const awsLambdaListEventSourceMappings: ToolCase = {
  name: 'aws_lambda_list_event_source_mappings',
  minimalArguments: {},
  expectedArguments: [
    'lambda', 'list-event-source-mappings',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: ['PT-AWS-LAMBDA-LIST-EVENT-SOURCE-MAPPINGS-01'],
  pagination: { ids: ['PT-AWS-LAMBDA-LIST-EVENT-SOURCE-MAPPINGS-02'] },
}
