import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_ec2_describe_instances',
  minimal: {},
  full: {
    instance_ids: ['i-0123456789abcdef0'],
    filters: [{ name: 'instance-state-name', values: ['running'] }],
    ...PAGING_FULL,
    ...COMMON_FULL,
  },
  required: [],
  invalid: {
    'instance_ids が空': { instance_ids: [] },
    'filters の values が空': { filters: [{ name: 'tag:Name', values: [] }] },
  },
  strictElement: { filters: [{ name: 'tag:Name', values: ['web'], extra: 1 }] },
}
