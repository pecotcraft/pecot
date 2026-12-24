import type { ToolCase } from './tool-case.js'

export const awsEcrDescribeImages: ToolCase = {
  name: 'aws_ecr_describe_images',
  minimalArguments: { repository_name: 'order-api' },
  expectedArguments: [
    'ecr', 'describe-images',
    '--repository-name', 'order-api',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: ['PT-AWS-ECR-DESCRIBE-IMAGES-01'],
  pagination: { ids: ['PT-AWS-ECR-DESCRIBE-IMAGES-04'] },
}
