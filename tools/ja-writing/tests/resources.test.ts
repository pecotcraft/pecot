/**
@module-tag component
*/
import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import { findResource, missingMessage, resourcesRoot, VERSION_FILE } from '../src/resources.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

testFeature('JA_WRITING-ALL-RUNTIME_ENVIRONMENT')

describe('resources', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('XDG_CACHE_HOME が絶対パスなら、その下を導入先にする', async () => {
    await explains('資源の導入先を決める `resourcesRoot` のテストです。`XDG_CACHE_HOME` が絶対パスの場合に、その下を導入先として返すことを確認します。')
    const environment = givenStepSync('絶対パスの XDG_CACHE_HOME がある', () => ({ XDG_CACHE_HOME: '/cache' }))
    const root = whenStepSync('導入先を求める', () => resourcesRoot(environment))
    thenStepSync('導入先が XDG_CACHE_HOME の下になる', () => {
      expect(root).toBe('/cache/pecot/ja-writing')
    })
  })

  it('XDG_CACHE_HOME が相対パスか未設定なら、~/.cache の下を導入先にする', async () => {
    await explains('資源の導入先を決める `resourcesRoot` のテストです。`XDG_CACHE_HOME` が相対パスの場合と未設定の場合に、`~/.cache` の下を導入先として返すことを確認します。')
    const environments = givenStepSync('相対パスの XDG_CACHE_HOME と、未設定の環境がある', () => [{ XDG_CACHE_HOME: 'cache' }, {}])
    const roots = whenStepSync('2 つの環境の導入先を求める', () => environments.map(environment => resourcesRoot(environment)))
    thenStepSync('どちらも ~/.cache の下になる', () => {
      expect(roots).toEqual([path.join(homedir(), '.cache', 'pecot', 'ja-writing'), path.join(homedir(), '.cache', 'pecot', 'ja-writing')])
    })
  })

  it('版の目印が無い資源は、導入済みとせず、導入のコマンドを示す文を作る', async () => {
    await explains('資源を探す `findResource` と `missingMessage` のテストです。版の目印のファイルが存在しない場合に、導入先を返さず、導入のコマンドと導入先を含む文を作ることを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const environment = { XDG_CACHE_HOME: created }
    const knp = path.join(created, 'pecot', 'ja-writing', 'knp')
    await givenStep('版の目印の無い資源がある', () => writeIn(knp, 'bin/knp', ''))
    const result = whenStepSync('資源を探し、導入の文を作る', () => ({ found: findResource('knp', environment), message: missingMessage('KNP', 'knp', environment) }))
    thenStepSync('導入済みとならず、導入の文が期待どおりになる', () => {
      expect(result.found).toBeUndefined()
      expect(result.message).toBe(`KNP is not installed, so this rule cannot check the document. Run \`bash tools/ja-writing/bin/setup-resources.sh knp\` at the repository root to install it in ${knp}.`)
    })
  })

  it('版の目印がある資源は、導入済みとして導入先を返す', async () => {
    await explains('資源を探す `findResource` のテストです。版の目印のファイルが存在する場合に、導入先を返すことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const environment = { XDG_CACHE_HOME: created }
    const knp = path.join(created, 'pecot', 'ja-writing', 'knp')
    await givenStep('版の目印のある資源がある', () => writeIn(knp, VERSION_FILE, '1\n'))
    const found = whenStepSync('資源を探す', () => findResource('knp', environment))
    thenStepSync('導入先が返る', () => {
      expect(found).toBe(knp)
    })
  })
})
