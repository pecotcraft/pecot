/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { buildAppManifest } from '../app-manifest.js'
import type { AppManifest } from '../app-manifest.js'

testFeature('PW-MCP-APP_CREATE')

// plugins/pecot-workflow/cli/templates/app/manifest.json を写す。実物の値は pecot-workflow の app-manifest-permissions.test.ts が確かめる
const TEMPLATE: AppManifest = {
  name: 'pecot-workflow-<owner>',
  url: 'https://pecotcraft.github.io/pecot/',
  redirect_url: 'http://127.0.0.1:<port>/callback',
  public: false,
  default_permissions: { contents: 'write', issues: 'read' },
}

describe('buildAppManifest', () => {
  it('名前を省略すると、名前を pecot-workflow-<owner> に、リダイレクト先を 127.0.0.1 のポートの callback に置き換える', async () => {
    await explains('manifest を組み立てる `buildAppManifest` のテストです。名前を省略した場合に、`name` が `pecot-workflow-<owner>` に、`redirect_url` が指定したポートの URL になることを確認します。')
    const template = givenStepSync('同梱の manifest と同じ形の manifest がある', () => TEMPLATE)
    const manifest = whenStepSync('owner と port だけを渡して manifest を組み立てる', () => buildAppManifest(template, { owner: 'acme', port: 49_152 }))
    thenStepSync('名前とリダイレクト先が利用者ごとの値になる', () => {
      expect(manifest.name).toBe('pecot-workflow-acme')
      expect(manifest.redirect_url).toBe('http://127.0.0.1:49152/callback')
    })
  })

  it('名前を指定すると、指定した名前を使用する', async () => {
    await explains('manifest を組み立てる `buildAppManifest` のテストです。`name` を指定した場合に、`pecot-workflow-<owner>` でなく指定した名前を使用することを確認します。')
    const template = givenStepSync('同梱の manifest と同じ形の manifest がある', () => TEMPLATE)
    const manifest = whenStepSync('名前を指定して manifest を組み立てる', () => buildAppManifest(template, { owner: 'acme', port: 49_152, name: 'acme-bot' }))
    thenStepSync('指定した名前になる', () => {
      expect(manifest.name).toBe('acme-bot')
    })
  })

  it('名前とリダイレクト先のほかの項目は、同梱の manifest の値のまま返す', async () => {
    await explains('manifest を組み立てる `buildAppManifest` のテストです。`url`・`public`・`default_permissions` が同梱の manifest の値から変わらず、webhook の項目も追加されないことを確認します。')
    const template = givenStepSync('同梱の manifest と同じ形の manifest がある', () => TEMPLATE)
    const manifest = whenStepSync('manifest を組み立てる', () => buildAppManifest(template, { owner: 'acme', port: 49_152 }))
    thenStepSync('名前とリダイレクト先のほかは同梱の manifest と同じになる', () => {
      expect(manifest).toEqual({ ...TEMPLATE, name: 'pecot-workflow-acme', redirect_url: 'http://127.0.0.1:49152/callback' })
      expect(manifest).not.toHaveProperty('hook_attributes')
      expect(manifest).not.toHaveProperty('default_events')
    })
  })
})
