/**
@module-tag component
*/
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-ALL-RUNTIME_ENVIRONMENT')

const require = createRequire(import.meta.url)

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null
}

function webTreeSitterVersion(packageJson: string): unknown {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 自身と依存の package.json を読む
  const parsed: unknown = JSON.parse(readFileSync(packageJson, 'utf8'))
  return isRecord(parsed) && isRecord(parsed['dependencies']) ? parsed['dependencies']['web-tree-sitter'] : undefined
}

describe('web-tree-sitter のバージョン', () => {
  // 片方だけを上げると、同梱の wasm の文法が読めなくなる。上げるときは、2 つを同時に更新する。
  it('web-tree-sitter のバージョンを、comments plugin と同じ値に固定している', async () => {
    await explains('`web-tree-sitter` の依存のバージョンのテストです。text-rules の `package.json` の値が、comments plugin の値と同じ文字列であることを確認します。')
    const packages = givenStepSync('text-rules と comments plugin の package.json のパスがある', () => ({
      own: require.resolve('../package.json'),
      comments: require.resolve('@cffnpwr/textlint-plugin-comments/package.json'),
    }))
    const versions = whenStepSync('それぞれの package.json から web-tree-sitter のバージョンを読み取る', () => ({
      own: webTreeSitterVersion(packages.own),
      comments: webTreeSitterVersion(packages.comments),
    }))
    thenStepSync('2 つのバージョンは同じ文字列になっている', () => {
      expect(typeof versions.own).toBe('string')
      expect(versions.own).toBe(versions.comments)
    })
  })
})
