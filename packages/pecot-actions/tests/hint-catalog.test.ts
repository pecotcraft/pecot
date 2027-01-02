/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはこのリポの action.yml だけ */
// lib の案内の一覧の action の形が、action.yml の inputs と合うかを確かめる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { ACTION_HINT_COMMANDS } from '@pecot/workflow-core/commands-shared/hint-catalog.js'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

testFeature('PA-ACTION-COMMON')

const ACTIONS_ROOT = path.resolve(import.meta.dirname, '..')

// token は案内に出さない。kebab-case の input を、案内の形の snake_case にする
function actionInputs(name: string): string[] {
  const action: unknown = parse(readFileSync(path.join(ACTIONS_ROOT, name, 'action.yml'), 'utf8'))
  const inputs: unknown = typeof action === 'object' && action !== null ? Reflect.get(action, 'inputs') : undefined
  if (typeof inputs !== 'object' || inputs === null) throw new TypeError(`${name}/action.yml に inputs がありません`)
  return Object.keys(inputs).filter(input => input !== 'token').map(input => input.replaceAll('-', '_')).toSorted((first, second) => first.localeCompare(second))
}

describe('ACTION_HINT_COMMANDS', () => {
  it.for(ACTION_HINT_COMMANDS.map(shape => ({ name: shape.name.replaceAll('_', '-'), inputs: shape.inputs })))('$name の形の inputs が、action.yml の token 以外の inputs と同じになる', async (row) => {
    await explains(`次に打つ操作の案内に使う \`ACTION_HINT_COMMANDS\` の \`${row.name}\` の形のテストです。形の \`inputs\` が、\`${row.name}/action.yml\` の \`token\` を除いた \`inputs\` を snake_case にしたものと一致することを確認します。`)
    const shapeInputs = await givenStep(`${row.name} の形の inputs がある`, () => [...row.inputs].toSorted((first, second) => first.localeCompare(second)))
    const actionSideInputs = await whenStep('action.yml から token 以外の inputs を snake_case で読み出す', () => actionInputs(row.name))
    await thenStep('形の inputs が action.yml の inputs と同じになる', () => {
      expect(shapeInputs).toEqual(actionSideInputs)
    })
  })
})
