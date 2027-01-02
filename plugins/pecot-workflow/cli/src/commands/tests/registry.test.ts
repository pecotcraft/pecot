/**
@module-tag component
*/
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { z } from 'zod'

import { compareStrings } from '../../../tests/parity/baseline.js'
import { COMMON_OUTPUT_KEYS, interfaceIdOf } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { ACTION_HINT_COMMANDS } from '@pecot/workflow-core/commands-shared/hint-catalog.js'
import { COMMAND_GROUPS, toolNameViolations } from '@pecot/workflow-core/commands-shared/names.js'
import { PR_RESTACK_HINT } from '@pecot/workflow-core/domain/tool-hints/pr-restack.js'
import { PROJECT_ACTIVATE_HINT } from '@pecot/workflow-core/domain/tool-hints/project-activate.js'
import { PROJECT_CHECK_HINT } from '@pecot/workflow-core/domain/tool-hints/project-check.js'
import { SESSION_FINISH_HINT } from '@pecot/workflow-core/domain/tool-hints/session-finish.js'
import { TOOLS } from '../registry.js'

testFeature('PW-MCP-COMMON')

const GENERATED = path.resolve(import.meta.dirname, '../../../../interface/generated.json')
const EntrySchema = z.object({ id: z.string() })
const GeneratedSchema = z.object({ entries: z.array(EntrySchema) })

describe('ツールの一覧', () => {
  it('登録したツールの名前は重複しない', async () => {
    await explains('登録済みのツールの一覧（`TOOLS`）のテストです。ツールの名前がすべて異なることを確認します。')
    const tools = givenStepSync('ツールが登録されている', () => TOOLS)
    const names = whenStepSync('ツールの名前の集合を作る', () => new Set(tools.map(tool => tool.name)))
    thenStepSync('名前がすべて異なる', () => {
      expect(names.size).toBe(tools.length)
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

  it('ツールは、名前の 1 語目ごとにまとめ、グループの語彙の順に並べる', async () => {
    await explains('ツールの並び順のテストです。登録済みのツールが、名前の 1 語目ごとにまとまり、1 語目がグループの語彙（`COMMAND_GROUPS`）の順に並ぶことを確認します。')
    const names = givenStepSync('登録済みのツールの名前がある', () => TOOLS.map(tool => tool.name))
    const words = whenStepSync('ツール名の 1 語目を登録の順に並べ、連続する同じ語を 1 つにまとめる', () => names
      .map(name => name.slice(0, name.indexOf('_')))
      .filter((word, index, all) => word !== all[index - 1]))
    thenStepSync('1 語目が語彙の順に 1 度ずつ並ぶ', () => {
      const vocabulary = COMMAND_GROUPS.map(group => group.name).filter(group => !group.includes('_'))
      expect(words).toEqual(vocabulary.filter(word => words.includes(word)))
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

  it.for([PROJECT_ACTIVATE_HINT, PROJECT_CHECK_HINT, PR_RESTACK_HINT, SESSION_FINISH_HINT])('共有の処理が案内する $name の入力名が、ツールの定義の入力名と同じになる', async (hint) => {
    await explains('共有の処理が案内の文に記載するツールの入力名のテストです。`libs/workflow-core` のファイルに記載した入力名が、登録済みのツールの入力名と同じ順で一致することを確認します。')
    const registered = givenStepSync('登録済みのツールがある', () => TOOLS)
    const inputs = whenStepSync('案内と同じ名前のツールの入力名を求める', () => Object.keys(registered.find(tool => tool.name === hint.name)?.input.shape ?? {}))
    thenStepSync('案内の入力名が、ツールの入力名と一致する', () => {
      expect(hint.inputs).toEqual(inputs)
    })
  })

  it('actions/ の処理の案内は、ツールと同じ名前を持たない', async () => {
    await explains('操作の案内に使う `ACTION_HINT_COMMANDS` のテストです。actions/ の処理の名前に、登録済みのツールと同じものが存在しないことを確認します。')
    const names = givenStepSync('登録済みのツールの名前がある', () => new Set(TOOLS.map(tool => tool.name)))
    const shared = whenStepSync('ツールにもある pecot-actions の処理の名前を抽出する', () => ACTION_HINT_COMMANDS.map(shape => shape.name).filter(name => names.has(name)))
    thenStepSync('共通の名前が 1 つも無い', () => {
      expect(shared).toEqual([])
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
