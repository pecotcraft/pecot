import type { ToolCase } from './tool-case.js'

export const awsStsGetCallerIdentity: ToolCase = {
  name: 'aws_sts_get_caller_identity',
  minimalArguments: {},
  expectedArguments: ['sts', 'get-caller-identity', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
}
