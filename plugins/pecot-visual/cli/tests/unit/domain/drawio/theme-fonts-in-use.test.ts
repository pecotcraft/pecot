/**
@module-tag component
*/
// domain/drawio/url.ts の themeFontsInUse に対するテスト。

import { expect, it } from 'vitest'

import { themeFontsInUse } from '../../../../src/domain/drawio/url.js'
import { explains } from '../../../_helpers/explains.js'
import { testFeature } from '../../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../_helpers/step.js'

testFeature('PV-MCP-DRAWIO_CREATE')

const THEME = { body: ['Test Sans', 'Fallback Sans'], eastAsian: 'Test Sans JP' }

function diagram(fontFamily: string, label: string): string {
  return `<mxfile><diagram><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="x" vertex="1" style="html=1;fontFamily=${fontFamily};" value="${label}"/></root></mxGraphModel></diagram></mxfile>`
}

const rows = [
  { situation: '日本語のラベルに、本文と日本語の書体を指定した図', fontFamily: 'Test Sans, Test Sans JP, sans-serif', label: '受付 A', expected: ['Test Sans', 'Test Sans JP'] },
  { situation: '英数字だけのラベルに、本文と日本語の書体を指定した図', fontFamily: 'Test Sans, Test Sans JP, sans-serif', label: 'Report', expected: ['Test Sans'] },
  { situation: '書体の名前の大文字と小文字がテーマと異なる図', fontFamily: 'test sans', label: 'Report', expected: ['Test Sans'] },
  { situation: '本文の 2 番目の書体だけを指定した図', fontFamily: 'Fallback Sans', label: 'Report', expected: [] },
  { situation: 'テーマに無い書体だけを指定した図', fontFamily: 'sans-serif', label: '受付', expected: [] },
]

it.for(rows)('$situation では、テーマの書体のうち $expected を返す', async ({ situation, fontFamily, label, expected }) => {
  await explains(`図の文字に指定されたテーマの書体を返す \`themeFontsInUse\` のテストです。${situation}の場合に、読み込みの失敗を知らせる対象の書体だけを返すことを確認します。`)
  const xml = givenStepSync('書体を指定したラベルの図', () => diagram(fontFamily, label))
  const fonts = whenStepSync('図で使用しているテーマの書体を調べる', () => themeFontsInUse(xml, THEME))
  thenStepSync('対象の書体だけを返す', () => {
    expect(fonts).toEqual(expected)
  })
})
