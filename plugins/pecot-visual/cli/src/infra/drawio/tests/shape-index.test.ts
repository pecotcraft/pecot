/**
@module-tag component-integration
*/
// 配布する図形の一覧と、線画のアイコンの読み込みのテスト。主要なサービスの名前で、目的の図形が先頭になることも確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'
import { searchShapes, type ShapeLibrary } from '../../../domain/drawio/shape-search.js'
import { resolvePluginRoot } from '../../_shared/plugin-root.js'
import { loadShapeIndex } from '../shape-index.js'

testFeature('PV-MCP-DRAWIO_SEARCH')

interface ShapeCase {
  readonly library: ShapeLibrary
  readonly query: string
  readonly title: string
}

const AWS_SERVICES: readonly (readonly [query: string, title: string])[] = [
  ['lambda', 'Lambda'],
  ['eks', 'Elastic Kubernetes Service'],
  ['ecs', 'Elastic Container Service'],
  ['fargate', 'Fargate'],
  ['ec2', 'EC2'],
  ['elastic load balancing', 'Elastic Load Balancing'],
  ['elb', 'Elastic Load Balancing'],
  ['cloudfront', 'CloudFront'],
  ['route 53', 'Route 53'],
  ['api gateway', 'API Gateway'],
  ['aurora', 'Aurora'],
  ['rds', 'RDS'],
  ['dynamodb', 'DynamoDB'],
  ['elasticache', 'ElastiCache'],
  ['s3', 'Simple Storage Service (S3)'],
  ['amazon s3', 'Simple Storage Service (S3)'],
  ['cloudwatch', 'CloudWatch'],
  ['sqs', 'Simple Queue Service'],
  ['sns', 'Simple Notification Service'],
  ['eventbridge', 'EventBridge'],
  ['waf', 'WAF'],
  ['cognito', 'Cognito'],
  ['iam', 'Identity & Access Management'],
  ['secrets manager', 'Secrets Manager'],
  ['aws cloud', 'AWS Cloud'],
  ['vpc', 'VPC'],
  ['public subnet', 'Public subnet'],
  ['private subnet', 'Private subnet'],
]

const AZURE_SERVICES: readonly (readonly [query: string, title: string])[] = [
  ['app service', 'App Services'],
  ['function app', 'Function Apps'],
  ['cosmos db', 'Cosmos DB'],
  ['sql database', 'SQL Database'],
  ['kubernetes service', 'Kubernetes Services'],
  ['virtual machine', 'Virtual Machine'],
  ['storage account', 'Storage Accounts'],
  ['key vault', 'Key Vaults'],
  ['application gateway', 'Application Gateways'],
  ['front door', 'Front Doors'],
  ['service bus', 'Service Bus'],
  ['azure openai', 'OpenAI'],
]

describe('loadShapeIndex', () => {
  const index = loadShapeIndex(resolvePluginRoot())

  it.each<ShapeCase>([
    ...AWS_SERVICES.map(([query, title]) => ({ library: 'aws', query, title }) satisfies ShapeCase),
    ...AZURE_SERVICES.map(([query, title]) => ({ library: 'azure', query, title }) satisfies ShapeCase),
  ])('$library の $query を検索すると、先頭が $title になる', async ({ library, query, title }) => {
    await explains(`配布する図形の一覧のテストです。\`${query}\` を検索した場合に、エージェントが先頭の図形を使えば正しい図形になるよう、\`${title}\` が先頭に並ぶことを確認します。`)
    const shapes = givenStepSync('配布する図形の一覧がある', () => index)
    const [first] = whenStepSync(`${query} を検索する`, () => searchShapes(shapes, query, library))
    thenStepSync(`先頭の名前が ${title} になる`, () => {
      expect(first?.title).toBe(title)
    })
  })

  it('AWS と Azure の図形は、名前・style・大きさを持ち、同じ名前と style の図形は 1 つだけになる', async () => {
    await explains('配布する図形の一覧のテストです。どの図形も空でない名前と style と、正の大きさを持ち、種類・名前・style の組が重複しないことを確認します。')
    const shapes = givenStepSync('配布する図形の一覧がある', () => index)
    const drawn = whenStepSync('AWS と Azure の図形を取り出す', () => shapes.filter(shape => shape.library !== 'icon'))
    thenStepSync('値が欠けた図形と、重複した図形が無い', () => {
      expect(drawn.filter(shape => shape.title.trim() === '' || shape.style === '' || !(shape.width > 0) || !(shape.height > 0))).toEqual([])
      expect(drawn.filter(shape => /\s{2,}|\n/.test(shape.title))).toEqual([])
      expect(new Set(drawn.map(shape => JSON.stringify([shape.library, shape.title, shape.style]))).size).toBe(drawn.length)
    })
  })

  it('線画のアイコンは、icon:// の形の参照を持つ', async () => {
    await explains('線画のアイコンの読み込みのテストです。`development/server.svg` が、`icon://development/server` の参照になることを確認します。')
    const shapes = givenStepSync('配布する図形の一覧がある', () => index)
    const icons = whenStepSync('線画のアイコンを取り出す', () => shapes.filter(shape => shape.library === 'icon'))
    thenStepSync('server の参照があり、どの参照も分類と名前の形になる', () => {
      expect(icons).toContainEqual({ library: 'icon', title: 'server', tags: '', icon: 'icon://development/server' })
      expect(icons.filter(shape => !/^icon:\/\/[\w-]+\/[\w-]+$/.test(shape.icon))).toEqual([])
    })
  })
})
