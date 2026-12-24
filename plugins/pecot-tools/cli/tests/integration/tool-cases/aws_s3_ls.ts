import type { ToolCase } from './tool-case.js'

export const awsS3Ls: ToolCase = {
  name: 'aws_s3_ls',
  minimalArguments: {},
  expectedArguments: ['s3', 'ls', '--no-cli-pager'],
  happyPathIds: [],
}
