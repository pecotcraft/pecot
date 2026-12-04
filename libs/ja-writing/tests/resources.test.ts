import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { step, stepSync } from '../../interface-spec/src/vitest/step.ts'
import { findResource, missingMessage, resourcesRoot, VERSION_FILE } from '../lib/resources.ts'
import { explains } from './helpers/explains.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

describe('resources', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('XDG_CACHE_HOME が絶対パスならその下を、それ以外なら ~/.cache の下を導入先にする', async () => {
    await explains('資源の導入先を決める `resourcesRoot` のテストです。`XDG_CACHE_HOME` が絶対パスの場合はその下を使い、未設定と相対パスの場合は `~/.cache` の下を使うことを確認します。')
    stepSync('3 つの環境の導入先を比べる', () => {
      expect(resourcesRoot({ XDG_CACHE_HOME: '/cache' })).toBe('/cache/pecot/ja-writing')
      expect(resourcesRoot({ XDG_CACHE_HOME: 'cache' })).toBe(path.join(homedir(), '.cache', 'pecot', 'ja-writing'))
      expect(resourcesRoot({})).toBe(path.join(homedir(), '.cache', 'pecot', 'ja-writing'))
    })
  })

  it('版の目印がある資源だけを導入済みとし、無ければ導入のコマンドを示す文を作る', async () => {
    await explains('資源を探す `findResource` と `missingMessage` のテストです。版の目印のファイルが存在する場合だけ導入先を返し、存在しない場合の文に導入のコマンドと導入先を含むことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const environment = { XDG_CACHE_HOME: created }
    const knp = path.join(created, 'pecot', 'ja-writing', 'knp')
    await step('版の目印の無い資源を用意する', () => writeIn(knp, 'bin/knp', ''))
    stepSync('導入前の結果を比べる', () => {
      expect(findResource('knp', environment)).toBeUndefined()
      expect(missingMessage('KNP', 'knp', environment)).toBe(`KNP is not installed, so this rule cannot check the document. Run \`bash libs/ja-writing/scripts/setup-resources.sh knp\` at the repository root to install it in ${knp}.`)
    })
    await step('版の目印を書く', () => writeIn(knp, VERSION_FILE, '1\n'))
    stepSync('導入後の結果を比べる', () => {
      expect(findResource('knp', environment)).toBe(knp)
    })
  })
})
