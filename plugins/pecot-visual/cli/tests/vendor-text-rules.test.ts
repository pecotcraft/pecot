/**
@module-tag component
*/
// vendor/text-rules は、assets/slidev の build が読む libs/text-rules へのリンク。git にはリンクとして 1 件だけ入る。
/* eslint-disable security/detect-non-literal-fs-filename -- 固定のリンクと、そこから決めたパスだけを読む */
import { execFileSync } from 'node:child_process'
import { readlinkSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PV-ALL-MAINTENANCE')

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../..')
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '../..')
const LINK = path.join(PLUGIN_ROOT, 'vendor/text-rules')

describe('vendor/text-rules', () => {
  it('git の index ではリンク（mode 120000）の 1 件だけで、実ディレクトリのファイルが入らない', async () => {
    await explains('`vendor/text-rules` の git での扱いのテストです。git の index に、リンク（mode `120000`）の 1 件だけが登録され、実ディレクトリのファイルが含まれないことを確認します。')
    const pathspec = givenStepSync('プラグインの vendor/text-rules がある', () => 'vendor/text-rules')
    const entries = whenStepSync('git の index の登録を読む', () => execFileSync('git', ['ls-files', '--stage', '--', pathspec], { cwd: PLUGIN_ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(line => line !== ''))
    thenStepSync('登録が mode 120000 の 1 件だけになる', () => {
      expect(entries.map(line => line.split(' ', 1)[0])).toEqual(['120000'])
    })
  })

  it('リンク先は ../../../libs/text-rules で、repo 共通のライブラリの実体を指す', async () => {
    await explains('`vendor/text-rules` のリンク先のテストです。リンク先が `../../../libs/text-rules` で、リポジトリ共通のライブラリの実体を指していることを確認します。')
    const link = givenStepSync('vendor/text-rules のリンクがある', () => LINK)
    const library = givenStepSync('repo 共通のライブラリがある', () => path.join(REPO_ROOT, 'libs/text-rules'))
    const resolved = whenStepSync('リンク先と実体のパスを読む', () => ({
      target: readlinkSync(link),
      real: realpathSync(link),
      expected: realpathSync(library),
    }))
    thenStepSync('リンク先が ../../../libs/text-rules で、実体がライブラリを指す', () => {
      expect(resolved.target).toBe('../../../libs/text-rules')
      expect(resolved.real).toBe(resolved.expected)
    })
  })
})
