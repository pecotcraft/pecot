/**
@module-tag component
*/
// 配布する GitHub App の manifest の権限が、ワークフローと github-ops の action がトークンの発行で指定する権限と一致することを確かめる。
// ワークフローは配布する写し（cli/workflows/）を読む。写しと packages/pecot-actions/workflows/ の一致は packages/pecot-actions/tests/templates.test.ts が確かめる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { WORKFLOW_DOCTOR_TOKEN_PERMISSIONS } from '@pecot/workflow-core/commands-shared/github-ops-parameters.js'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PW-MCP-APP_CREATE')

const cliRoot = path.resolve(import.meta.dirname, '..')
const TOKEN_TEMPLATES: readonly string[] = [
  readFileSync(path.join(cliRoot, 'workflows', 'pecot-github-ops.yml'), 'utf8'),
  readFileSync(path.join(cliRoot, 'workflows', 'pecot-board-sync.yml'), 'utf8'),
]
const MANIFEST = readFileSync(path.join(cliRoot, 'templates', 'app', 'manifest.json'), 'utf8')
const LEVELS: readonly string[] = ['read', 'write', 'admin']
const TOKEN_ACTION = 'actions/create-github-app-token@'
const PERMISSION_INPUT = 'permission-'

interface Step {
  readonly uses?: string
  readonly with?: Readonly<Record<string, unknown>>
}
interface Workflow {
  readonly jobs: Readonly<Record<string, { readonly steps?: readonly Step[] }>>
}

function readManifest(): Readonly<Record<string, unknown>> {
  // eslint-disable-next-line no-restricted-syntax -- 配布する manifest の JSON。形は下のテストが確かめる
  return JSON.parse(MANIFEST) as Record<string, unknown>
}

function strongerOf(a: string | undefined, b: string): string {
  return a !== undefined && LEVELS.indexOf(a) > LEVELS.indexOf(b) ? a : b
}

// リテラルか式の中の 'read'・'write'・'admin' のうち、最も強い段階
function strongestLevel(input: string, value: unknown): string {
  const text = String(value)
  const strongest = LEVELS.findLast(level => text === level || text.includes(`'${level}'`))
  if (strongest === undefined) throw new Error(`${input} の値から権限の段階を読み取れない: ${text}`)
  return strongest
}

// ワークフローのトークンの発行の permission-* の入力を、権限の名前と段階の表に加える
function addTokenPermissions(permissions: Map<string, string>, template: string): void {
  // eslint-disable-next-line no-restricted-syntax -- 配布する pecot-actions のワークフローの YAML
  const workflow = parse(template) as Workflow
  const tokenSteps = Object.values(workflow.jobs)
    .flatMap(job => job.steps ?? [])
    .filter(step => step.uses?.startsWith(TOKEN_ACTION) === true)
  const inputs = tokenSteps.flatMap(step => Object.entries(step.with ?? {}))
  for (const [input, value] of inputs) {
    if (!input.startsWith(PERMISSION_INPUT)) continue
    const name = input.slice(PERMISSION_INPUT.length).replaceAll('-', '_')
    permissions.set(name, strongerOf(permissions.get(name), strongestLevel(input, value)))
  }
}

function permissionUnion(): Readonly<Record<string, string>> {
  const permissions = new Map<string, string>()
  for (const template of TOKEN_TEMPLATES) addTokenPermissions(permissions, template)
  // workflow-doctor のトークンは、ワークフローの step でなく github-ops の action が発行する
  for (const [name, level] of Object.entries(WORKFLOW_DOCTOR_TOKEN_PERMISSIONS)) permissions.set(name, strongerOf(permissions.get(name), level))
  return Object.fromEntries(permissions)
}

describe('GitHub App の manifest', () => {
  it('default_permissions が、pecot-github-ops.yml と pecot-board-sync.yml のトークンの権限の和と、最も強い段階で一致する', async () => {
    await explains('配布する GitHub App の manifest の権限のテストです。`default_permissions` が、トークンの発行で指定する権限の和と一致することを確認します。指定は、2 つのワークフローの `permission-*` と、github-ops の action の `workflow-doctor` のトークンの権限です。各権限は、指定のうち最も強い段階です。')
    const manifest = givenStepSync('配布する manifest と 2 つのワークフローがある', readManifest)
    const union = whenStepSync('ワークフローと github-ops の action のトークンの発行の権限を 1 つの一覧にする', permissionUnion)
    thenStepSync('一覧が manifest の default_permissions と一致する', () => {
      expect(union['contents']).toBe('write')
      expect(manifest['default_permissions']).toEqual(union)
    })
  })

  it('非公開の App として作成し、webhook の項目を持たない', async () => {
    await explains('配布する GitHub App の manifest の項目のテストです。`public` が `false` で、`hook_attributes` と `default_events` が存在しないことを確認します。')
    const manifest = givenStepSync('配布する manifest がある', readManifest)
    const keys = whenStepSync('manifest の項目の名前を読む', () => Object.keys(manifest))
    thenStepSync('public が false で、webhook の項目が無い', () => {
      expect(manifest['public']).toBe(false)
      expect(keys).not.toContain('hook_attributes')
      expect(keys).not.toContain('default_events')
    })
  })
})
