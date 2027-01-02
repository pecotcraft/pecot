/**
@module-tag component
*/
// projectPackageJsonSource の検証。name・version・private・type と、テーマ 1 つだけの dependencies を書くことを固定する。

import { describe, expect, it } from 'vitest'

import { projectPackageJsonSource } from '../package-json.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CREATE')

describe('projectPackageJsonSource', () => {
  it('name・version・private・type と、テーマ 1 つだけの dependencies を書く', async () => {
    await explains('Slidev のプロジェクトの `package.json` を作成する `projectPackageJsonSource` のテストです。名前とテーマを渡した場合に、`name`・`version`・`private`・`type` と、テーマ 1 つだけの `dependencies` を持つ JSON が作成されることを確認します。')
    const options = givenStepSync('名前とテーマの名前と取得元がある', () => ({
      name: 'my-talk',
      themeName: 'slidev-theme-sample',
      themeSpec: 'git+https://example.com/org/theme.git#v1.2.0',
    }))
    const result = whenStepSync('package.json の中身を作る', () => projectPackageJsonSource(options))
    thenStepSync('name・version・private・type と、テーマ 1 つだけの dependencies を持つ JSON になる', () => {
      expect(result).toBe(`${JSON.stringify({
        name: 'my-talk',
        version: '0.0.0',
        private: true,
        type: 'module',
        dependencies: { 'slidev-theme-sample': 'git+https://example.com/org/theme.git#v1.2.0' },
      }, undefined, 2)}\n`)
    })
  })

  it('scope 付きのテーマ名も dependencies のキーにそのまま使う', async () => {
    await explains('Slidev のプロジェクトの `package.json` を作成する `projectPackageJsonSource` のテストです。`@scope/slidev-theme-x` のようにスコープ付きのテーマ名を渡した場合に、その名前が変わらずに `dependencies` のキーとして使われることを確認します。')
    const options = givenStepSync('scope 付きのテーマ名がある', () => ({ name: 't', themeName: '@scope/slidev-theme-x', themeSpec: 'file:../theme' }))
    const result = whenStepSync('package.json の中身を作る', () => projectPackageJsonSource(options))
    // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
    const parsed = JSON.parse(result) as { dependencies: Record<string, string> }
    thenStepSync('scope 付きのテーマ名が dependencies のキーになる', () => {
      expect(parsed.dependencies).toStrictEqual({ '@scope/slidev-theme-x': 'file:../theme' })
    })
  })
})
