import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_ecr_describe_images',
  minimal: { repository_name: 'repo' },
  full: {
    repository_name: 'repo',
    registry_id: '123456789012',
    image_ids: [{ image_tag: 'latest', image_digest: 'sha256:abc' }],
    tag_status: 'TAGGED',
    ...PAGING_FULL,
    ...COMMON_FULL,
  },
  required: ['repository_name'],
  invalid: {
    'tag_status が enum 外': { tag_status: 'MAYBE' },
    'image_ids が 101 件': { image_ids: Array.from({ length: 101 }, () => ({ image_tag: 't' })) },
  },
  strictElement: { repository_name: 'repo', image_ids: [{ image_tag: 'latest', extra: 1 }] },
}
