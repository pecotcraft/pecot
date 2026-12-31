/* eslint-disable unicorn/no-null -- 公式の結果の JSON にある null を再現する */
// 公式の GitHub MCP の、ボードの一覧・ボード 1 つの読み取りの結果を写す関数の振る舞い。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { GET_PROJECT, LIST_PROJECTS, projectOf, projectsPageOf } from '../official-reads-project.js'

describe('projectsPageOf', () => {
  it.for([
    { name: 'ボードが 1 件あり、続きのページがある型付きの出力', read: { projects: { projects: [{ number: 1 }], pageInfo: { hasNextPage: true } } }, numbers: [1], hasNextPage: true },
    { name: 'ボードの配列が null の型付きの出力', read: { projects: { projects: null } }, numbers: [], hasNextPage: false },
    { name: 'ボードが 2 件あり、続きのページが無い text の形', read: { projects: [{ number: 3 }, { number: 4 }], pageInfo: { hasNextPage: false } }, numbers: [3, 4], hasNextPage: false },
    { name: 'ボードの配列が null の text の形', read: { projects: null }, numbers: [], hasNextPage: false },
  ])('$name から、ボードと続きのページの有無を返す', async (row) => {
    await explains('ボードの一覧の 1 ページを読む `projectsPageOf` のテストです。公式の MCP が返す 2 つの形のどちらでも、ボードの番号と続きのページの有無を同じ形で返すことを確認します。')
    const read = givenStepSync('ボードの一覧の読み取りの結果がある', () => LIST_PROJECTS.parse(row.read))
    const page = whenStepSync('1 ページのボードを取り出す', () => projectsPageOf(read))
    thenStepSync('ボードの番号と続きのページの有無が期待どおりになっている', () => {
      expect(page.projects.map(project => project.number)).toEqual(row.numbers)
      expect(page.hasNextPage).toBe(row.hasNextPage)
    })
  })
})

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
