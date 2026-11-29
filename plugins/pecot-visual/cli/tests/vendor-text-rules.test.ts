// vendor/text-rules は、assets/slidev の build が読む libs/text-rules へのリンク。git にはリンクとして 1 件だけ入る。
import { execFileSync } from 'node:child_process'
import { readlinkSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { stepSync } from './_helpers/step.js'

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../..')
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '../..')
const LINK = path.join(PLUGIN_ROOT, 'vendor/text-rules')

describe('vendor/text-rules', () => {
  it('git の index ではリンク（mode 120000）の 1 件だけで、実ディレクトリのファイルが入らない', async () => {
    await explains('`vendor/text-rules` の git での扱いのテストです。git の index に、リンク（mode `120000`）の 1 件だけが登録され、実ディレクトリのファイルが含まれないことを確認します。')
    const entries = stepSync('git の index の vendor/text-rules の登録を読む', () => execFileSync('git', ['ls-files', '--stage', '--', 'vendor/text-rules'], { cwd: PLUGIN_ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(line => line !== ''))
    stepSync('登録が mode 120000 の 1 件だけであることを比べる', () => {
      expect(entries.map(line => line.split(' ', 1)[0])).toEqual(['120000'])
    })
  })

  it('リンク先は ../../../libs/text-rules で、repo 共通のライブラリの実体を指す', async () => {
    await explains('`vendor/text-rules` のリンク先のテストです。リンク先が `../../../libs/text-rules` で、リポジトリ共通のライブラリの実体を指していることを確認します。')
    const resolved = stepSync('リンク先と実体のパスを読む', () => ({
      target: readlinkSync(LINK),
      real: realpathSync(LINK),
      expected: realpathSync(path.join(REPO_ROOT, 'libs/text-rules')),
    }))
    stepSync('リンク先と実体を比べる', () => {
      expect(resolved.target).toBe('../../../libs/text-rules')
      expect(resolved.real).toBe(resolved.expected)
    })
  })
})
