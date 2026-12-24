import type { ToolCase } from './tool-case.js'

export const awsS3Ls: ToolCase = {
  name: 'aws_s3_ls',
  minimalArguments: {},
  expectedArguments: ['s3', 'ls', '--no-cli-pager'],
  happyPathIds: [],
  invalidFormats: [
    {
      name: 's3 ls の s3_uri が s3:// で始まらないとき',
      args: { s3_uri: 'example-bucket/logs/' },
      ids: ['PT-AWS-S3-LS-03'],
    },
  ],
}
