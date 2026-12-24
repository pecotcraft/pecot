import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { z } from 'zod'

import { compareStrings } from '../../../tests/parity/baseline.js'
import { COMMON_OUTPUT_KEYS, interfaceIdOf } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { TOOL_HINT_COMMANDS } from '@pecot/workflow-core/commands-shared/hint-catalog.js'
import { toolNameViolations } from '@pecot/workflow-core/commands-shared/names.js'
import { TOOLS } from '../registry.js'

const TOOL_COUNT = 24
const GENERATED = path.resolve(import.meta.dirname, '../../../../interface/generated.json')
const EntrySchema = z.object({ id: z.string() })
const GeneratedSchema = z.object({ entries: z.array(EntrySchema) })

describe('ツールの一覧', () => {
  it('24 個が登録され、名前は重複しない', async () => {
    await explains('登録済みのツールの一覧（`TOOLS`）のテストです。ツールが 24 個あり、名前がすべて異なることを確認します。')
    const tools = givenStepSync('ツールが登録されている', () => TOOLS)
    const names = whenStepSync('ツールの名前の集合を作る', () => new Set(tools.map(tool => tool.name)))
    thenStepSync('ツールが 24 個で、名前がすべて異なる', () => {
      expect(tools).toHaveLength(TOOL_COUNT)
      expect(names.size).toBe(TOOL_COUNT)
    })
  })

  it('ツールの ID の一覧が、定義書の項目の ID の一覧と一致する', async () => {
    await explains('ツールと定義書（`generated.json`）の対応のテストです。各ツールの名前から作成した ID を並べ替えた一覧が、定義書の項目の ID の一覧と一致することを確認します。')
    const generatedPath = givenStepSync('定義書のパスがある', () => GENERATED)
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 定数のパス
    const generated = whenStepSync('定義書を読む', () => GeneratedSchema.parse(JSON.parse(readFileSync(generatedPath, 'utf8'))))
    const ids = whenStepSync('ツールの ID を作る', () => TOOLS.map(tool => interfaceIdOf(tool.name)))
    thenStepSync('ツールの ID の一覧が、定義書の項目の ID の一覧と同じになっている', () => {
      expect(ids.toSorted(compareStrings)).toEqual(generated.entries.map(entry => entry.id).toSorted(compareStrings))
    })
  })

  it('すべてのツールの名前が、ツール名の規則に違反しない', async () => {
    await explains('ツール名の規則のテストです。登録済みのすべてのツールの名前について、`toolNameViolations` が違反を 1 件も返さないことを確認します。')
    const names = givenStepSync('登録済みのツールの名前がある', () => TOOLS.map(tool => tool.name))
    const violations = whenStepSync('ツール名の規則の違反を求める', () => toolNameViolations(names))
    thenStepSync('違反が無い', () => {
      expect(violations).toEqual([])
    })
  })

  it('ツールは、1 語目のグループごとにまとめ、決められた順に並べる', async () => {
    await explains('ツールの並び順のテストです。登録済みのツールが、`project`・`board`・`issue` などのグループごとにまとまり、グループと各ツールが決められた順に並ぶことを確認します。')
    const names = givenStepSync('登録済みのツールの名前がある', () => TOOLS.map(tool => tool.name))
    const ordered = whenStepSync('ツール名を登録の順に並べる', () => [...names])
    thenStepSync('ツール名がグループごとに、決められた順に並んでいる', () => {
      expect(ordered).toEqual([
        'project_list', 'project_check', 'project_activate', 'project_link', 'project_get', 'project_set', 'project_unset',
        'board_check',
        'issue_check', 'issue_dependency_check', 'issue_comment_check', 'issue_judge',
        'session_start', 'session_show', 'session_finish',
        'pr_check', 'pr_restack', 'pr_wait',
        'pr_attachment_render', 'pr_attachment_create',
        'branch_check',
        'workflow_install', 'workflow_doctor',
        'app_create',
      ])
    })
  })

  it.for(TOOLS.map(tool => ({ name: tool.name, output: tool.output })))('$name の output は、入力の向きと出力の向きで JSON Schema が同じになる', async ({ output }) => {
    await explains('各ツールの `output` の JSON Schema のテストです。入力の向き（`input`）で変換した結果と、出力の向き（`output`）で変換した結果が一致することを確認します。')
    const target = givenStepSync('ツールの output がある', () => output)
    const schemas = whenStepSync('入力の向きと出力の向きで JSON Schema を作る', () => ({ input: z.toJSONSchema(target, { io: 'input' }), output: z.toJSONSchema(target, { io: 'output' }) }))
    thenStepSync('2 つの JSON Schema が同じになっている', () => {
      expect(schemas.input).toEqual(schemas.output)
    })
  })

  it('lib の案内の一覧のツールの形が、登録した形と同じになる', async () => {
    await explains('`libs/workflow-core` の案内に使うツールの一覧（`TOOL_HINT_COMMANDS`）のテストです。一覧のツール名と入力名が、登録済みのツールの値と同じ順で一致することを確認します。')
    const registered = givenStepSync('登録済みのツールがある', () => TOOLS)
    const shapes = whenStepSync('ツールごとの名前と入力名を求める', () => registered.map(tool => ({ name: tool.name, inputs: Object.keys(tool.input.shape) })))
    thenStepSync('案内の一覧が、登録したツールの名前・入力名に一致する', () => {
      expect(TOOL_HINT_COMMANDS).toEqual(shapes)
    })
  })

  it('どのツールの output も、最上位に MCP の結果の共通の項目の名前を含まない', async () => {
    await explains('MCP の結果に共通する項目の名前（`COMMON_OUTPUT_KEYS`）のテストです。登録済みのどのツールの `output` も、最上位にその名前を持たないことを確認します。')
    const registered = givenStepSync('登録済みのツールがある', () => TOOLS)
    const overlaps = whenStepSync('output が共通の項目の名前を持つツールを探す', () => registered.flatMap(tool => COMMON_OUTPUT_KEYS
      .filter(key => Object.hasOwn(tool.output.shape, key))
      .map(key => `${tool.name}: ${key}`)))
    thenStepSync('重なりが無い', () => {
      expect(overlaps).toEqual([])
    })
  })
})
