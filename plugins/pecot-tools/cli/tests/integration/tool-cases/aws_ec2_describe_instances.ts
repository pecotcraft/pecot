import type { ToolCase } from './tool-case.js'

export const awsEc2DescribeInstances: ToolCase = {
  name: 'aws_ec2_describe_instances',
  minimalArguments: {},
  expectedArguments: ['ec2', 'describe-instances', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
