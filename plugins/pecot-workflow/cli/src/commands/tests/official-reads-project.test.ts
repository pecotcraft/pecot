/**
@module-tag component
*/
// 公式の GitHub MCP の、ボード 1 つの読み取りの結果を写す関数の振る舞い。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { GET_PROJECT, projectOf } from '../official-reads-project.js'

testFeature('PW-MCP-COMMON')

describe('projectOf', () => {
  it.for([
    { name: 'project のキーで包まれた形', read: { project: { number: 5, title: 'board' } } },
    { name: '包まれていない形', read: { number: 5, title: 'board' } },
    { name: 'project のキーがボードの形でない値を持つ形', read: { number: 5, title: 'board', project: 'other' } },
  ])('$name から、ボードの番号と題を返す', async (row) => {
    await explains('ボード 1 つの読み取りの結果を写す `projectOf` のテストです。`project` のキーで包まれた形と包まれていない形のどちらでも、同じボードを返すことを確認します。')
    const read = givenStepSync('ボード 1 つの読み取りの結果がある', () => GET_PROJECT.parse(row.read))
    const project = whenStepSync('ボードを取り出す', () => projectOf(read))
    thenStepSync('番号と題が期待どおりになっている', () => {
      expect(project.number).toBe(5)
      expect(project.title).toBe('board')
    })
  })
})
