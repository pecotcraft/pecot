/**
@module-tag component
*/
// 図形の検索の順位と、語の比べ方のテスト。配布する一覧での結果は infra/drawio/tests/shape-index.test.ts が確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'
import { searchShapes, type DrawioShape } from '../shape-search.js'

testFeature('PV-MCP-DRAWIO_SEARCH')

function shape(title: string, tags = '', library: 'aws' | 'azure' = 'aws'): DrawioShape {
  return { library, title, tags, style: `title=${title}`, width: 78, height: 78 }
}

function icon(title: string): DrawioShape {
  return { library: 'icon', title, tags: '', icon: `icon://development/${title}` }
}

function titlesOf(shapes: readonly DrawioShape[], query: string): readonly string[] {
  return searchShapes(shapes, query).map(found => found.title)
}

describe('searchShapes', () => {
  it('名前が同じもの、名前に語があるもの、名前の語の先頭が一致するもの、検索用の語が一致するものの順に並べる', async () => {
    await explains('図形の検索の順位のテストです。`Lambda`・`Lambda Function`・`Lambdas3 Tool`・検索用の語にだけ `lambda` を持つ図形を検索した場合に、名前の一致の強いものから順に並ぶことを確認します。')
    const shapes = givenStepSync('一致の弱い順に並べた図形の一覧がある', () => [
      shape('Compute', 'lambda'),
      shape('Lambdaedge'),
      shape('Lambda Function'),
      shape('Lambda'),
      shape('Storage', 'bucket'),
    ])
    const titles = whenStepSync('lambda を検索する', () => titlesOf(shapes, 'lambda'))
    thenStepSync('一致の強い順に並び、一致しない図形は無い', () => {
      expect(titles).toEqual(['Lambda', 'Lambda Function', 'Lambdaedge', 'Compute'])
    })
  })

  it('同じ順位の図形は、名前の短い順に並べ、長さも同じなら一覧の順に並べる', async () => {
    await explains('図形の検索の順位のテストです。どれも名前に `queue` を持つ図形を検索した場合に、名前の短いものが先になり、同じ長さでは一覧の順のままになることを確認します。')
    const shapes = givenStepSync('長さの異なる名前の図形がある', () => [shape('Queue Storage'), shape('Queue BB'), shape('Queue AA')])
    const titles = whenStepSync('queue を検索する', () => titlesOf(shapes, 'queue'))
    thenStepSync('短い順に並び、同じ長さは一覧の順になる', () => {
      expect(titles).toEqual(['Queue BB', 'Queue AA', 'Queue Storage'])
    })
  })

  it.each([
    { query: 's3', title: 'Simple Storage Service (S3)', other: 'S3 Files', reason: '名前の括弧の中の略称' },
    { query: 'ECS', title: 'Elastic Container Service', other: 'ECS Anywhere', reason: '名前の語の頭文字をつないだ略称' },
    { query: 'iam', title: 'Identity & Access Management', other: 'IAM Roles', reason: '記号を含む名前の略称' },
    { query: 'amazon bedrock', title: 'Bedrock', other: 'Amazon Bedrock Kit', reason: '提供元の名前を付けた語' },
    { query: 'app service', title: 'App Services', other: 'App Service Plans', reason: '名前の複数形' },
    { query: 'container registry', title: 'Container Registries', other: 'Container Registry Task', reason: 'y で終わる語の複数形' },
  ])('$reason の $query を、名前が同じ図形として $title に一致させる', async ({ query, title, other, reason }) => {
    await explains(`図形の検索の語の比べ方のテストです。${reason}の \`${query}\` を検索した場合に、語を名前に含むだけの \`${other}\` より先に、\`${title}\` が並ぶことを確認します。`)
    const shapes = givenStepSync(`${other} と ${title} がある`, () => [shape(other), shape(title)])
    const [first] = whenStepSync(`${query} を検索する`, () => titlesOf(shapes, query))
    thenStepSync(`先頭が ${title} になる`, () => {
      expect(first).toBe(title)
    })
  })

  it('検索の語が 2 つ以上あると、すべての語が一致する図形だけを返す', async () => {
    await explains('図形の検索のテストです。`private subnet` を検索した場合に、片方の語だけを持つ図形が結果に入らないことを確認します。')
    const shapes = givenStepSync('片方の語だけを持つ図形がある', () => [shape('Public subnet'), shape('Private subnet'), shape('PrivateLink')])
    const titles = whenStepSync('private subnet を検索する', () => titlesOf(shapes, 'private subnet'))
    thenStepSync('両方の語を持つ図形だけになる', () => {
      expect(titles).toEqual(['Private subnet'])
    })
  })

  it.each(['データベース', '---', ''])('英数字の語が無い「%s」を検索すると、空の配列を返す', async (query) => {
    await explains('図形の検索のテストです。英数字の語が 1 つも無い文字列を検索した場合に、すべての図形ではなく、空の配列が返ることを確認します。')
    const shapes = givenStepSync('図形がある', () => [shape('Bedrock'), icon('server')])
    const titles = whenStepSync('検索する', () => titlesOf(shapes, query))
    thenStepSync('1 件も返らない', () => {
      expect(titles).toEqual([])
    })
  })

  it('library を指定すると、その種類の図形だけを返す', async () => {
    await explains('図形の検索の対象のテストです。`library` に `icon` を指定した場合に、同じ名前の `aws` と `azure` の図形が結果に入らないことを確認します。')
    const shapes = givenStepSync('同じ名前の図形が 3 種類ある', () => [shape('Server'), shape('Server', '', 'azure'), icon('server')])
    const found = whenStepSync('library に icon を指定して server を検索する', () => searchShapes(shapes, 'server', 'icon'))
    thenStepSync('線画のアイコンだけになる', () => {
      expect(found).toEqual([icon('server')])
    })
  })

  it('線画のアイコンは、名前の頭文字では一致しない', async () => {
    await explains('図形の検索の語の比べ方のテストです。頭文字をつなぐと `iam` になる線画のアイコンがある場合に、`iam` の結果に入らないことを確認します。')
    const shapes = givenStepSync('頭文字が iam になるアイコンと、IAM の図形がある', () => [icon('image-arrow-middle'), shape('Identity & Access Management')])
    const titles = whenStepSync('iam を検索する', () => titlesOf(shapes, 'iam'))
    thenStepSync('IAM の図形だけになる', () => {
      expect(titles).toEqual(['Identity & Access Management'])
    })
  })
})
