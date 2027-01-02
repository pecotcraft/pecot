/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { missingAppPermissions } from '../app-manifest.js'
import type { AppPermissionLevel } from '../app-manifest.js'

testFeature('PA-ACTION-GITHUB_OPS')

const REQUIRED: Readonly<Record<string, AppPermissionLevel>> = {
  secrets: 'read',
  contents: 'write',
  issues: 'read',
}

describe('missingAppPermissions', () => {
  it('インストールに無い権限を、必要な段階と一緒に名前の順で返す', async () => {
    await explains('インストールの権限の不足を判定する `missingAppPermissions` のテストです。manifest にあってインストールに無い権限を、必要な段階と共に名前の順で返すことを確認します。')
    const granted = givenStepSync('インストールに contents の write だけがある', () => ({ contents: 'write' }))
    const shortages = whenStepSync('manifest の権限と比べる', () => missingAppPermissions(granted, REQUIRED))
    thenStepSync('issues と secrets を不足として返す', () => {
      expect(shortages).toEqual([
        { name: 'issues', required: 'read', granted: undefined },
        { name: 'secrets', required: 'read', granted: undefined },
      ])
    })
  })

  it('インストールの段階が manifest より弱いと、その権限を不足として返す', async () => {
    await explains('インストールの権限の不足を判定する `missingAppPermissions` のテストです。manifest が `write` を必要とする権限がインストールでは `read` の場合に、不足として返すことを確認します。')
    const granted = givenStepSync('インストールの contents が read', () => ({ contents: 'read', issues: 'read', secrets: 'read' }))
    const shortages = whenStepSync('manifest の権限と比べる', () => missingAppPermissions(granted, REQUIRED))
    thenStepSync('contents を不足として返す', () => {
      expect(shortages).toEqual([{ name: 'contents', required: 'write', granted: 'read' }])
    })
  })

  it('インストールの段階が manifest と同じか強いと、不足を返さない', async () => {
    await explains('インストールの権限の不足を判定する `missingAppPermissions` のテストです。インストールの段階が manifest と同じ場合と、`admin` のように強い場合に、不足を返さないことを確認します。')
    const granted = givenStepSync('インストールの権限が manifest と同じか強い', () => ({ contents: 'admin', issues: 'write', secrets: 'read' }))
    const shortages = whenStepSync('manifest の権限と比べる', () => missingAppPermissions(granted, REQUIRED))
    thenStepSync('不足が無い', () => {
      expect(shortages).toEqual([])
    })
  })

  it('manifest に無い権限がインストールにあっても、不足に含めない', async () => {
    await explains('インストールの権限の不足を判定する `missingAppPermissions` のテストです。GitHub がすべての App に付与する `metadata` のように、manifest に無い権限を判定から除外することを確認します。')
    const granted = givenStepSync('manifest に無い metadata の権限をインストールが持つ', () => ({ contents: 'write', issues: 'read', secrets: 'read', metadata: 'read' }))
    const shortages = whenStepSync('manifest の権限と比べる', () => missingAppPermissions(granted, REQUIRED))
    thenStepSync('不足が無い', () => {
      expect(shortages).toEqual([])
    })
  })

  it('インストールの値が read・write・admin のどれでもないと、その権限を不足として返す', async () => {
    await explains('インストールの権限の不足を判定する `missingAppPermissions` のテストです。インストールの値が想定外の文字列の場合に、その権限を不足として返すことを確認します。')
    const granted = givenStepSync('インストールの issues の値が想定外の文字列', () => ({ contents: 'write', issues: 'none', secrets: 'read' }))
    const shortages = whenStepSync('manifest の権限と比べる', () => missingAppPermissions(granted, REQUIRED))
    thenStepSync('issues を不足として返す', () => {
      expect(shortages).toEqual([{ name: 'issues', required: 'read', granted: 'none' }])
    })
  })
})
