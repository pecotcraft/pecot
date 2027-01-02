/**
@module-tag component
*/
// draw.io のソースコードから図形を取り出す処理のテスト。取得はせず、同じ形の短いソースコードを渡す。
import { describe, expect, it } from 'vitest'

import { extractShapes, type SidebarSource } from '../bin/generate-drawio-shapes.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PV-MCP-DRAWIO_SEARCH')

const SOURCE = `
(function() {
  Sidebar.prototype.addSamplePalette = function() {
    var sb = this
    this.setCurrentSearchEntryLibrary('aws4', 'sample')
    this.addPaletteFunctions('sample', 'Sample', false, [
      this.createVertexTemplateEntry('shape=a;', 78, 63.75999999999999, '', 'Lambda', null, null, this.getTagsForStencil('mxgraph.aws4', 'lambda', 'compute').join(' ')),
      this.createVertexTemplateEntry('shape=a;', 60, 60, '', 'Lambda', null, null, 'copy'),
      this.createVertexTemplateEntry('shape=b;', 10, 20, 'Label', null, null, null, ''),
      this.createVertexTemplateEntry('shape=c;', 10, 20, '', 'AWS Iot\\nGreengrass', null, null, ''),
      this.createEdgeTemplateEntry('edgeStyle=none;', 50, 50, '', 'Arrow', null, ''),
    ])
  }
})()
`

describe('extractShapes', () => {
  it('図形の style・大きさ・名前・検索用の語を取り出し、線と重複した図形を除く', async () => {
    await explains('draw.io のソースコードから図形を取り出す `extractShapes` のテストです。名前と style が同じ図形は先に定義されたものだけを残し、名前の無い図形には図に表示する語を使い、名前の改行は空白に置き換えることを確認します。')
    const sources = givenStepSync('図形と線を追加するソースコードがある', (): readonly SidebarSource[] => [{ library: 'aws', method: 'addSamplePalette', code: SOURCE }])
    const shapes = whenStepSync('図形を取り出す', () => extractShapes(sources))
    thenStepSync('線と重複を除いた 3 件になる', () => {
      expect(shapes).toEqual([
        { library: 'aws', title: 'Lambda', style: 'shape=a;', width: 78, height: 63.76, tags: 'aws4 lambda compute' },
        { library: 'aws', title: 'Label', style: 'shape=b;', width: 10, height: 20, tags: '' },
        { library: 'aws', title: 'AWS Iot Greengrass', style: 'shape=c;', width: 10, height: 20, tags: '' },
      ])
    })
  })

  it('図形を追加するメソッドが無いと、メソッドの名前を示して失敗する', async () => {
    await explains('draw.io のソースコードの形が変わった場合のテストです。図形を追加するメソッドが見つからない場合に、空の一覧にはならず、メソッドの名前を含むエラーになることを確認します。')
    const sources = givenStepSync('図形を追加するメソッドの無いソースコードがある', (): readonly SidebarSource[] => [{ library: 'aws', method: 'addMissingPalette', code: '' }])
    const extract = whenStepSync('図形を取り出す', () => extractShapes.bind(undefined, sources))
    thenStepSync('メソッドの名前を示して失敗する', () => {
      expect(extract).toThrow('addMissingPalette')
    })
  })
})
