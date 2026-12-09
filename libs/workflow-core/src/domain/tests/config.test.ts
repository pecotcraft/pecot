import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { parseJson } from '../../../tests/_helpers/json.js'
import { validationErrorOutput } from '../../../tests/_helpers/python-output.js'
import { aggregationRepositoryReference, ConfigError, findRepository, getDevelopBranch, getFieldId, getOptionId, getReleaseBranch, parseProjectConfig, serializeProjectConfig, WORKFLOW_STATUSES, withAggregationRepository, withRepositoryAppended, withRepositoryReplaced, projectConfigFileName, workflowFieldId } from '../config.js'
import type { ProjectConfig } from '../config.js'
import { InvalidValueError } from '../errors.js'
import type { JsonValue } from '../python-format.js'

function sampleConfigData(): Record<string, JsonValue> {
  return {
    host: 'ghes.example.com',
    owner: 'test-owner',
    project: {
      number: 1,
      id: 'PVT_test123',
      board_url: 'https://ghes.example.com/users/test-owner/projects/1',
      fields: {
        workflow: {
          id: 'FIELD_workflow',
          options: { backlog: 'opt_backlog', ready: 'opt_ready', active: 'opt_active', in_review: 'opt_in_review', archived: 'opt_archived' },
        },
        priority: { id: 'FIELD_priority', options: { high: 'opt_high', medium: 'opt_medium', low: 'opt_low' } },
        size: { id: 'FIELD_size', options: { xs: 'opt_xs', s: 'opt_s', m: 'opt_m', l: 'opt_l' } },
      },
    },
    repositories: [
      { owner: 'test-owner', name: 'test-repo', develop_branch: 'develop' },
      { owner: 'test-owner', name: 'another-repo' },
    ],
  }
}

function sampleConfig(): ProjectConfig {
  return parseProjectConfig(sampleConfigData())
}

function withRepositories(repositories: readonly JsonValue[]): ProjectConfig {
  return parseProjectConfig({ ...sampleConfigData(), repositories })
}

function validationMessage(data: JsonValue): string {
  try {
    parseProjectConfig(data)
  }
  catch (error: unknown) {
    if (error instanceof InvalidValueError) return error.message
    throw error
  }
  throw new Error('例外が出なかった')
}

describe('列挙値', () => {
  it('ワークフローのステータスの列挙値は、backlog から archived までの 7 つを順に返す', async () => {
    await explains('ワークフローのステータスの定数（`WORKFLOW_STATUSES`）のテストです。`backlog` から `archived` までの 7 つの値が、決まった順序で並んでいることを確認します。')
    const definition = givenStepSync('ワークフローのステータスの列挙値の定義がある', () => WORKFLOW_STATUSES)
    const statuses = whenStepSync('列挙値を並びのまま読み出す', () => [...definition])
    thenStepSync('backlog から archived までの 7 つを定義順に並べる', () => {
      expect(statuses).toEqual(['backlog', 'pending', 'blocked', 'ready', 'active', 'in_review', 'archived'])
    })
  })
})

describe('parseProjectConfig（モデルの値）', () => {
  it('ホスト・持ち主・プロジェクト・リポジトリを持つ辞書から、設定を読み取る', async () => {
    await explains('プロジェクトの設定を読み取る関数（`parseProjectConfig`）のテストです。ホスト・持ち主・プロジェクトの番号・リポジトリを持つ辞書から、それぞれの値を読み取ることを確認します。')
    const data = givenStepSync('ホスト・持ち主・プロジェクト・2 件のリポジトリを持つ辞書がある', () => sampleConfigData())
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('ホストと持ち主とプロジェクトの番号を読み取り、リポジトリは 2 件になる', () => {
      expect(config.host).toBe('ghes.example.com')
      expect(config.owner).toBe('test-owner')
      expect(config.project.number).toBe(1)
      expect(config.repositories).toHaveLength(2)
    })
  })

  it('workflow だけのフィールド定義も、設定として読み取る', async () => {
    await explains('`workflow` のフィールドだけを持つ辞書のテストです。ほかのフィールドと `board_url` は `undefined`、リポジトリは空の配列として読み取ることを確認します。')
    const data = givenStepSync('workflow のフィールドだけを持つ辞書がある', () => ({
      host: 'github.com',
      owner: 'test',
      project: { number: 1, id: 'PVT', fields: { workflow: { id: 'WF', options: {} } } },
    }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('workflow だけを持ち、ほかのフィールドと board_url は存在せず、リポジトリは空になる', () => {
      expect(config.project.fields.workflow).toEqual({ id: 'WF', options: {} })
      expect(config.project.fields.status).toBeUndefined()
      expect(config.project.board_url).toBeUndefined()
      expect(config.repositories).toEqual([])
    })
  })

  it('任意の項目が null の場合は、undefined として読み取る', async () => {
    await explains('リポジトリの任意の項目（`develop_branch`・`release_branch`）が `null` の場合のテストです。それらの項目は存在しないものとして、`undefined` になることを確認します。')
    const repositories = givenStepSync('develop_branch と release_branch が null のリポジトリがある', () => [{ owner: 'a', name: 'b', develop_branch: parseJson('null'), release_branch: parseJson('null') }])
    const config = whenStepSync('リポジトリを持つ設定を読み取る', () => withRepositories(repositories))
    thenStepSync('2 つのブランチの項目を持たないリポジトリになる', () => {
      expect(config.repositories[0]).toEqual({ owner: 'a', name: 'b' })
    })
  })

  it('release_branch を指定した場合は値を読み取り、指定しない場合は undefined にする', async () => {
    await explains('リポジトリに `release_branch` を指定した場合のテストです。指定した値をそのまま読み取り、指定しなかったリポジトリでは `undefined` になることを確認します。')
    const repositories = givenStepSync('release_branch を指定したリポジトリと、指定しないリポジトリがある', () => [
      { owner: 'o', name: 'r1', develop_branch: 'develop', release_branch: 'main' },
      { owner: 'o', name: 'r2' },
    ])
    const config = whenStepSync('リポジトリを持つ設定を読み取る', () => withRepositories(repositories))
    thenStepSync('指定したリポジトリは main を持ち、指定しないリポジトリは持たない', () => {
      expect(config.repositories[0]?.release_branch).toBe('main')
      expect(config.repositories[1]?.release_branch).toBeUndefined()
    })
  })

  it('廃止した changelog_file・packages・release_type を持つリポジトリも、検証エラーにせずそれらの値を読み捨てる', async () => {
    await explains('廃止した項目を書いたままの設定のテストです。以前は検証エラーになった値（`changelog_file` と `packages` の併用、範囲外の `release_type`）でも読み取れ、それらの項目が残らないことを確認します。')
    const repositories = givenStepSync('廃止した 3 つの項目を書いたままのリポジトリがある', () => [
      { owner: 'o', name: 'r', release_branch: 'main', changelog_file: 'C.md', packages: [{ name: 'a b', changelog: '' }], release_type: 'zz' },
    ])
    const config = whenStepSync('リポジトリを持つ設定を読み取る', () => withRepositories(repositories))
    thenStepSync('owner・name・release_branch だけを持ち、廃止した項目を残さない', () => {
      expect(config.repositories[0]).toEqual({ owner: 'o', name: 'r', release_branch: 'main' })
    })
  })

  it('未知のキーは読み捨てる（Python の既定と同じ）', async () => {
    await explains('設定に未知のキー（`extra`）が含まれる場合のテストです。Python の既定の動作と同じく、読み取った設定にそのキーが含まれないことを確認します。')
    const data = givenStepSync('未知のキー extra を含む辞書がある', () => ({ ...sampleConfigData(), extra: 1 }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('読み取った設定に extra のキーが含まれない', () => {
      expect(Object.keys(config)).not.toContain('extra')
    })
  })

  it('読み取った設定は、読み取り専用（凍結）にする', async () => {
    await explains('読み取った設定のテストです。設定とリポジトリの配列が、変更できない状態（凍結）になっていることを確認します。')
    const data = givenStepSync('設定の辞書がある', () => sampleConfigData())
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('設定とリポジトリの配列がどちらも凍結されている', () => {
      expect(Object.isFrozen(config)).toBe(true)
      expect(Object.isFrozen(config.repositories)).toBe(true)
    })
  })
})

describe('parseProjectConfig（旧い形）', () => {
  it('旧い設定の workflow_suffix は読み捨て、保存する内容にも含めない', async () => {
    await explains('旧い設定の項目（`workflow_suffix`）を含む辞書のテストです。読み取った設定にその項目は含まれず、保存する内容にも出力されないことを確認します。')
    const data = givenStepSync('旧い項目 workflow_suffix を含む辞書がある', () => ({ ...sampleConfigData(), workflow_suffix: 'test' }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    const saved = whenStepSync('読み取った設定を保存する内容に変換する', () => serializeProjectConfig(config))
    thenStepSync('読み取った設定と保存する内容に workflow_suffix を含めない', () => {
      expect(Object.keys(config)).not.toContain('workflow_suffix')
      expect(saved).not.toContain('workflow_suffix')
    })
  })

  it('旧い設定の fields.priority・fields.size は読み捨て、保存し直す内容にも含めない', async () => {
    await explains('旧い設定の項目（`fields.priority`・`fields.size`）を含む辞書のテストです。読み取った設定にそれらの項目は含まれず、保存し直した内容にも名前と ID が出力されないことを確認します。')
    const data = givenStepSync('fields.priority と fields.size を含む旧い設定の辞書がある', () => sampleConfigData())
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    const saved = whenStepSync('読み取った設定を保存し直す内容に変換する', () => serializeProjectConfig(config))
    thenStepSync('読み取った設定と保存し直す内容のどちらにも、2 つの項目が含まれない', () => {
      expect(Object.keys(config.project.fields)).not.toContain('priority')
      expect(Object.keys(config.project.fields)).not.toContain('size')
      expect(saved).not.toContain('"priority"')
      expect(saved).not.toContain('"size"')
      expect(saved).not.toContain('FIELD_priority')
      expect(saved).not.toContain('FIELD_size')
    })
  })

  it('workflow_suffix が存在しない設定も、読み取る', async () => {
    await explains('旧い項目の `workflow_suffix` が存在しない設定のテストです。エラーにならず、`workflow` のフィールドの ID を読み取ることを確認します。')
    const data = givenStepSync('workflow_suffix を持たない設定の辞書がある', () => sampleConfigData())
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('workflow のフィールドの ID を読み取る', () => {
      expect(config.project.fields.workflow.id).toBe('FIELD_workflow')
    })
  })
})

describe('parseProjectConfig（検証エラー）', () => {
  it.each(['config-aggregation-single-segment', 'config-nine-errors'])('検証エラーのメッセージは、%s の入力で Python の実出力と同じになる', async (id) => {
    await explains('検証エラーのメッセージのテストです。不正な設定を読み取ったときに、Python の実際の出力（`validationErrorOutput`）と同じメッセージの例外を投げることを確認します。')
    const { input, message } = givenStepSync(`Python が ${id} の不正な設定に対して出した検証エラーの入力とメッセージがある`, () => validationErrorOutput(id))
    const actual = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage(input))
    thenStepSync('Python の実出力と同じメッセージになる', () => {
      expect(actual).toBe(message)
    })
  })

  it('number が整数ではない場合は、小数の入力と、リストではない入力の検証エラーを返す', async () => {
    await explains('プロジェクトの番号が小数で、リポジトリがリストではない設定のテストです。2 件の検証エラーとして、`int_from_float` と `list_type` のメッセージを含めて返すことを確認します。')
    const data = givenStepSync('番号が小数で、リポジトリがリストではない辞書がある', () => {
      const base = sampleConfigData()
      const project = parseJson('{"number": 1.5, "id": "a", "fields": {"workflow": {"id": "x", "options": {}}}}')
      return { ...base, project, repositories: 'no' }
    })
    const message = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage(data))
    thenStepSync('int_from_float と list_type の 2 件の検証エラーを含む', () => {
      expect(message).toContain('2 validation errors for ProjectConfig\nproject.number\n  Input should be a valid integer, got a number with a fractional part [type=int_from_float, input_value=1.5, input_type=float]')
      expect(message).toContain('repositories\n  Input should be a valid list [type=list_type, input_value=\'no\', input_type=str]')
    })
  })

  it('設定がオブジェクトではない場合は、model_type の検証エラーを返す', async () => {
    await explains('設定として配列を渡した場合のテストです。辞書ではないため、`model_type` の検証エラーを、Python の出力と同じメッセージで返すことを確認します。')
    const data = givenStepSync('辞書ではなく配列の設定がある', () => parseJson('[1, 2, 3]'))
    const message = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage(data))
    thenStepSync('Python の出力と同じ model_type の検証エラーになる', () => {
      expect(message).toBe([
        '1 validation error for ProjectConfig',
        '  Input should be a valid dictionary or instance of ProjectConfig [type=model_type, input_value=[1, 2, 3], input_type=list]',
        '    For further information visit https://errors.pydantic.dev/2.14/v/model_type',
      ].join('\n'))
    })
  })

  it('入力値の表記が 50 文字を超える場合は、途中を省略して表示する（Python の実出力）', async () => {
    await explains('75 文字の値を持つ設定のテストです。検証エラーの `input_value` が、Python の実際の出力と同じく 50 文字を超える部分を省略した表記になることを確認します。')
    const data = givenStepSync('75 文字の host を持つ設定の辞書がある', () => ({ host: 'h'.repeat(75) }))
    const message = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage(data))
    thenStepSync('input_value の途中を省略した表記になる', () => {
      expect(message).toContain('input_value={\'host\': \'hhhhhhhhhhhhhhh...hhhhhhhhhhhhhhhhhhhhhh\'}, input_type=dict]')
    })
  })

  it('options が辞書ではない場合は、dict_type の検証エラーを返す', async () => {
    await explains('`workflow` の `options` が配列の設定のテストです。辞書ではないため、`dict_type` の検証エラーを返すことを確認します。')
    const data = givenStepSync('workflow の options が配列の辞書がある', () => {
      const project = parseJson('{"number": 1, "id": "a", "fields": {"workflow": {"id": "x", "options": [1]}}}')
      return { ...sampleConfigData(), project }
    })
    const message = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage(data))
    thenStepSync('options の位置に dict_type の検証エラーを含む', () => {
      expect(message).toContain('project.fields.workflow.options\n  Input should be a valid dictionary [type=dict_type, input_value=[1], input_type=list]')
    })
  })

  it('配列の要素がオブジェクトではない場合は、クラス名を含む model_type の検証エラーを返す', async () => {
    await explains('リポジトリの配列に、数値が含まれる設定のテストです。要素の位置とクラス名（`Repository`）を含む、`model_type` の検証エラーを返すことを確認します。')
    const data = givenStepSync('リポジトリの配列に数値を含む辞書がある', () => ({ ...sampleConfigData(), repositories: [1] }))
    const message = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage(data))
    thenStepSync('要素の位置とクラス名 Repository を含む model_type の検証エラーになる', () => {
      expect(message).toContain('repositories.0\n  Input should be a valid dictionary or instance of Repository [type=model_type, input_value=1, input_type=int]')
    })
  })
})

function numberOf(value: JsonValue): number {
  const project = { number: value, id: 'a', fields: { workflow: { id: 'x', options: {} } } }
  return parseProjectConfig({ ...sampleConfigData(), project }).project.number
}

describe('number の lax な変換（Python の実出力どおり）', () => {
  it.each([
    ['"12"', 12],
    ['" 12 "', 12],
    ['"+5"', 5],
    ['"-7"', -7],
    ['"1_000"', 1000],
    ['"1.0"', 1],
    ['"1.00"', 1],
    ['" 1.0 "', 1],
    ['"-0.0"', 0],
    ['true', 1],
    ['false', 0],
    ['2.0', 2],
  ])('number に %s を渡した場合は、整数 %d として読み取る', async (json, expected) => {
    await explains(`プロジェクトの番号の変換のテストです。文字列や真偽値など、\`${json}\` を渡した場合に、Python の既定と同じ変換で整数として読み取ることを確認します。`)
    const value = givenStepSync(`番号に ${json} を指定した設定がある`, () => parseJson(json))
    const number = whenStepSync('設定を読み取って、プロジェクトの番号を取り出す', () => numberOf(value))
    thenStepSync(`番号は整数 ${String(expected)} になる`, () => {
      expect(number).toBe(expected)
    })
  })

  it.each([
    ['"\u{FF11}\u{FF12}\u{FF13}"', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['"1.5"', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['"1."', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['".0"', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['"1e3"', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['""', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['"abc"', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['"0x10"', 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer'],
    ['1.5', 'int_from_float', 'Input should be a valid integer, got a number with a fractional part'],
    ['null', 'int_type', 'Input should be a valid integer'],
    ['[1]', 'int_type', 'Input should be a valid integer'],
    ['{"a": 1}', 'int_type', 'Input should be a valid integer'],
  ])('number に %s を渡した場合は、検証エラー %s を返す', async (json, type, text) => {
    await explains(`プロジェクトの番号の変換のテストです。整数に変換できない値（\`${json}\`）を渡した場合に、\`${type}\` の検証エラーと、Python と同じメッセージを返すことを確認します。`)
    const project = givenStepSync(`番号に ${json} を指定したプロジェクトがある`, () => ({ number: parseJson(json), id: 'a', fields: { workflow: { id: 'x', options: {} } } }))
    const message = whenStepSync('不正な設定を読み取って、検証エラーのメッセージを取り出す', () => validationMessage({ ...sampleConfigData(), project }))
    thenStepSync(`${type} の検証エラーと、Python と同じメッセージになる`, () => {
      expect(message).toContain(`${text} [type=${type}, `)
    })
  })
})

function aggregationData(extra: Readonly<Record<string, JsonValue>>): JsonValue {
  return {
    host: 'github.com',
    owner: 'acme-labs',
    project: { number: 1, id: 'PVT_xxx', fields: { workflow: { id: 'F_workflow', options: { backlog: 'o1', active: 'o2' } } } },
    repositories: [],
    ...extra,
  }
}

describe('aggregation_repo', () => {
  it('aggregation_repo を指定しない場合は、undefined にする', async () => {
    await explains('`aggregation_repo` を指定しない設定のテストです。読み取った値が `undefined` になることを確認します。')
    const data = givenStepSync('aggregation_repo を指定しない辞書がある', () => aggregationData({}))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('aggregation_repo は存在しない', () => {
      expect(config.aggregation_repo).toBeUndefined()
    })
  })

  it('aggregation_repo が null の場合も、undefined にする', async () => {
    await explains('`aggregation_repo` が `null` の設定のテストです。読み取った値が `undefined` になることを確認します。')
    const data = givenStepSync('aggregation_repo が null の辞書がある', () => aggregationData({ aggregation_repo: parseJson('null') }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('aggregation_repo は存在しない', () => {
      expect(config.aggregation_repo).toBeUndefined()
    })
  })

  it('aggregation_repo が owner/repo の形式の場合は、受け付ける', async () => {
    await explains('`aggregation_repo` に `a/b` を指定した場合のテストです。検証を通り、指定した値のまま読み取ることを確認します。')
    const data = givenStepSync('aggregation_repo が a/b の辞書がある', () => aggregationData({ aggregation_repo: 'a/b' }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    thenStepSync('aggregation_repo は a/b になる', () => {
      expect(config.aggregation_repo).toBe('a/b')
    })
  })

  it.each(['a', 'owner/repo/extra', ''])('aggregation_repo が %j の場合は、検証エラーを返す', async (value) => {
    await explains('`aggregation_repo` が `owner/repo` の形式ではない場合のテストです。要素が不足する値や、多すぎる値、空文字の場合に、形式を案内するメッセージの検証エラーを返すことを確認します。')
    const data = givenStepSync(`aggregation_repo が ${JSON.stringify(value)} の辞書がある`, () => aggregationData({ aggregation_repo: value }))
    const outcome = whenStepSync('辞書から設定を読み取る', () => outcomeOf(() => parseProjectConfig(data)))
    thenStepSync('owner/repo の形式を案内するメッセージの InvalidValueError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
      expect(() => replay(outcome)).toThrow('aggregation_repo must be in \'owner/repo\' form')
    })
  })

  it('aggregation_repo が配列の場合は、文字列ではないため検証エラーを返す', async () => {
    await explains('`aggregation_repo` に配列を指定した場合のテストです。文字列ではないため、検証エラーを返すことを確認します。')
    const data = givenStepSync('aggregation_repo が配列の辞書がある', () => aggregationData({ aggregation_repo: ['a/b'] }))
    const outcome = whenStepSync('辞書から設定を読み取る', () => outcomeOf(() => parseProjectConfig(data)))
    thenStepSync('文字列ではないことを示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('Input should be a valid string')
    })
  })
})

describe('フィールドの検索', () => {
  const config = sampleConfig()

  const withStatus = parseProjectConfig({
    ...sampleConfigData(),
    project: { number: 1, id: 'a', fields: { workflow: { id: 'FIELD_workflow', options: { active: 'opt_active' } }, status: { id: 'FIELD_status', options: { in_progress: 'opt_in_progress' } } } },
  })

  it('フィールド名から ID を求め、存在しない名前の場合は undefined を返す', async () => {
    await explains('フィールドの ID を求める関数（`getFieldId`）のテストです。`workflow` と `status` はそれぞれの ID を返し、存在しない名前の場合は `undefined` を返すことを確認します。')
    const target = givenStepSync('workflow と status のフィールドを持つ設定がある', () => withStatus)
    const ids = whenStepSync('3 つのフィールド名から ID を求める', () => ({
      workflow: getFieldId(target, 'workflow'),
      status: getFieldId(target, 'status'),
      missing: getFieldId(target, 'nonexistent'),
    }))
    thenStepSync('workflow と status は ID を返し、存在しない名前は undefined を返す', () => {
      expect(ids.workflow).toBe('FIELD_workflow')
      expect(ids.status).toBe('FIELD_status')
      expect(ids.missing).toBeUndefined()
    })
  })

  it('フィールド名と選択肢の名前から選択肢の ID を求め、存在しない組み合わせの場合は undefined を返す', async () => {
    await explains('選択肢の ID を求める関数（`getOptionId`）のテストです。存在するフィールドと選択肢の組み合わせはその ID を返し、存在しない選択肢やフィールドの場合は `undefined` を返すことを確認します。')
    const target = givenStepSync('workflow と status のフィールドを持つ設定がある', () => withStatus)
    const ids = whenStepSync('4 つの組み合わせから選択肢の ID を求める', () => ({
      workflowActive: getOptionId(target, 'workflow', 'active'),
      statusInProgress: getOptionId(target, 'status', 'in_progress'),
      missingOption: getOptionId(target, 'workflow', 'nonexistent'),
      missingField: getOptionId(target, 'nonexistent', 'active'),
    }))
    thenStepSync('存在する組み合わせは ID を返し、存在しない組み合わせは undefined を返す', () => {
      expect(ids.workflowActive).toBe('opt_active')
      expect(ids.statusInProgress).toBe('opt_in_progress')
      expect(ids.missingOption).toBeUndefined()
      expect(ids.missingField).toBeUndefined()
    })
  })

  it('旧い設定に fields.priority・fields.size があっても、priority・size のフィールドの ID は undefined を返す', async () => {
    await explains('旧い設定の項目（`fields.priority`・`fields.size`）を含む設定のテストです。それらは読み捨てられているため、フィールドの ID も選択肢の ID も `undefined` を返すことを確認します。')
    const target = givenStepSync('旧い fields.priority・fields.size を持つ辞書から読み取った設定がある', () => config)
    const ids = whenStepSync('priority と size のフィールドと選択肢の ID を求める', () => ({
      priority: getFieldId(target, 'priority'),
      size: getFieldId(target, 'size'),
      option: getOptionId(target, 'priority', 'high'),
    }))
    thenStepSync('どの ID も undefined を返す', () => {
      expect(ids.priority).toBeUndefined()
      expect(ids.size).toBeUndefined()
      expect(ids.option).toBeUndefined()
    })
  })

  it('進行の欄は、設定の workflow のフィールドの ID で指す', async () => {
    await explains('進行の欄の ID を求める関数（`workflowFieldId`）のテストです。設定の `workflow` のフィールドの ID（`FIELD_workflow`）を返すことを確認します。')
    const target = givenStepSync('workflow のフィールドの ID が FIELD_workflow の設定がある', () => config)
    const id = whenStepSync('進行の欄の ID を求める', () => workflowFieldId(target))
    thenStepSync('FIELD_workflow を返す', () => {
      expect(id).toBe('FIELD_workflow')
    })
  })
})

describe('projectConfigFileName', () => {
  it('ホスト・持ち主・番号から設定ファイルの名前を作成し、ボードの題は使わない', async () => {
    await explains('設定ファイルの名前を作成する関数（`projectConfigFileName`）のテストです。ホスト・持ち主・プロジェクトの番号を `_` でつないだ名前（`github.com_pecotcraft_3.json`）を返すことを確認します。')
    const parts = givenStepSync('ホスト github.com・持ち主 pecotcraft・プロジェクトの番号 3 がある', () => ({ host: 'github.com', owner: 'pecotcraft', number: 3 }))
    const name = whenStepSync('設定ファイルの名前を作成する', () => projectConfigFileName(parts.host, parts.owner, parts.number))
    thenStepSync('ホストと持ち主と番号を _ でつないだ名前になる', () => {
      expect(name).toBe('github.com_pecotcraft_3.json')
    })
  })
})

describe('リポジトリの検索', () => {
  const config = sampleConfig()

  it('owner と名前からリポジトリを探し、存在しない場合は undefined を返す', async () => {
    await explains('リポジトリを探す関数（`findRepository`）のテストです。設定にあるリポジトリはその設定を返し、存在しない名前の場合は `undefined` を返すことを確認します。')
    const target = givenStepSync('リポジトリ test-repo と another-repo を持つ設定がある', () => config)
    const found = whenStepSync('存在するリポジトリと存在しないリポジトリを探す', () => ({
      existing: findRepository(target, 'test-owner', 'test-repo'),
      missing: findRepository(target, 'test-owner', 'nonexistent'),
    }))
    thenStepSync('存在するリポジトリは test-repo を返し、存在しない名前は undefined を返す', () => {
      expect(found.existing?.name).toBe('test-repo')
      expect(found.missing).toBeUndefined()
    })
  })

  it('リポジトリの develop ブランチを返し、未設定の場合や、リポジトリが存在しない場合は undefined を返す', async () => {
    await explains('develop ブランチを求める関数（`getDevelopBranch`）のテストです。設定したリポジトリはそのブランチ名を返し、未設定のリポジトリや存在しないリポジトリの場合は `undefined` を返すことを確認します。')
    const target = givenStepSync('develop ブランチ付きの test-repo と、ブランチ無しの another-repo を持つ設定がある', () => config)
    const branches = whenStepSync('3 つのリポジトリの develop ブランチを求める', () => ({
      configured: getDevelopBranch(target, 'test-owner', 'test-repo'),
      unset: getDevelopBranch(target, 'test-owner', 'another-repo'),
      missing: getDevelopBranch(target, 'test-owner', 'nonexistent'),
    }))
    thenStepSync('設定したリポジトリは develop を返し、未設定と存在しないリポジトリは undefined を返す', () => {
      expect(branches.configured).toBe('develop')
      expect(branches.unset).toBeUndefined()
      expect(branches.missing).toBeUndefined()
    })
  })

  it('リポジトリの release ブランチを返し、未設定の場合や、リポジトリが存在しない場合は undefined を返す', async () => {
    await explains('release ブランチを求める関数（`getReleaseBranch`）のテストです。設定したリポジトリはそのブランチ名を返し、未設定のリポジトリや存在しないリポジトリの場合は `undefined` を返すことを確認します。')
    const withRelease = givenStepSync('release ブランチ付きの test-repo と、ブランチ無しの another-repo を持つ設定がある', () => withRepositories([{ owner: 'test-owner', name: 'test-repo', develop_branch: 'develop', release_branch: 'main' }, { owner: 'test-owner', name: 'another-repo' }]))
    const branches = whenStepSync('3 つのリポジトリの release ブランチを求める', () => ({
      configured: getReleaseBranch(withRelease, 'test-owner', 'test-repo'),
      unset: getReleaseBranch(withRelease, 'test-owner', 'another-repo'),
      missing: getReleaseBranch(withRelease, 'test-owner', 'nonexistent'),
    }))
    thenStepSync('設定したリポジトリは main を返し、未設定と存在しないリポジトリは undefined を返す', () => {
      expect(branches.configured).toBe('main')
      expect(branches.unset).toBeUndefined()
      expect(branches.missing).toBeUndefined()
    })
  })
})

describe('ConfigError', () => {
  it('ConfigError は、渡したメッセージを持つ', async () => {
    await explains('設定の例外クラス（`ConfigError`）のテストです。投げた例外が、渡したメッセージを持つことを確認します。')
    const message = givenStepSync('メッセージ「テストエラー」がある', () => 'テストエラー')
    const outcome = whenStepSync('そのメッセージで ConfigError を投げる', () => outcomeOf(() => {
      throw new ConfigError(message)
    }))
    thenStepSync('渡したメッセージを持つ例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('テストエラー')
    })
  })
})

describe('serializeProjectConfig', () => {
  it('2 スペースのインデントと末尾の改行で保存し、存在しない項目は出力しない', async () => {
    await explains('設定を保存する内容に変換する関数（`serializeProjectConfig`）のテストです。2 スペースのインデントで整形し、末尾に改行を付け、Python の `None` に当たる項目は出力しないことを確認します。')
    const data = givenStepSync('workflow のフィールドだけを持つ辞書がある', () => ({
      host: 'github.com',
      owner: 'test',
      project: { number: 1, id: 'PVT', fields: { workflow: { id: 'WF', options: {} } } },
    }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    const saved = whenStepSync('設定を保存する内容に変換する', () => serializeProjectConfig(config))
    thenStepSync('2 スペースのインデントで整形し、末尾に改行を付け、存在しない項目を出力しない', () => {
      expect(saved).toBe([
        '{',
        '  "host": "github.com",',
        '  "owner": "test",',
        '  "project": {',
        '    "number": 1,',
        '    "id": "PVT",',
        '    "fields": {',
        '      "workflow": {',
        '        "id": "WF",',
        '        "options": {}',
        '      }',
        '    }',
        '  },',
        '  "repositories": []',
        '}',
        '',
      ].join('\n'))
    })
  })

  it('キーの順序はモデルの定義順にし、入力の順序には依存しない', async () => {
    await explains('キーを入力と違う順序で書いた設定のテストです。保存する内容では、`host` から `aggregation_repo` までのキーが、モデルで定義した順序に並ぶことを確認します。')
    const data = givenStepSync('キーを定義と違う順序で書いた辞書がある', () => ({
      repositories: [{ release_branch: 'main', name: 'r', owner: 'o' }],
      project: { fields: { workflow: { options: {}, id: 'WF' } }, id: 'PVT', number: 1 },
      owner: 'o',
      host: 'h',
      aggregation_repo: 'a/b',
    }))
    const config = whenStepSync('辞書から設定を読み取る', () => parseProjectConfig(data))
    const saved = whenStepSync('設定を保存する内容に変換する', () => serializeProjectConfig(config))
    const keys = whenStepSync('保存する内容の最上位のキーを読み出す', () => Object.keys(parseJsonObject(saved)))
    thenStepSync('最上位のキーと、リポジトリのキーが、モデルの定義順に並ぶ', () => {
      expect(keys).toEqual(['host', 'owner', 'project', 'repositories', 'aggregation_repo'])
      expect(saved).toContain('"owner": "o",\n      "name": "r",\n      "release_branch": "main"')
    })
  })

  it('日本語は \\u エスケープせず、そのまま書き出す（ensure_ascii=False）', async () => {
    await explains('日本語の値を持つ設定のテストです。Python の `ensure_ascii=False` と同じく、`\\u` のエスケープをせず、日本語のまま保存する内容に出力することを確認します。')
    const repositories = givenStepSync('develop_branch が日本語のリポジトリがある', () => [{ owner: 'o', name: 'r', develop_branch: '開発' }])
    const config = whenStepSync('リポジトリを持つ設定を読み取る', () => withRepositories(repositories))
    const saved = whenStepSync('設定を保存する内容に変換する', () => serializeProjectConfig(config))
    thenStepSync('日本語を \\u でエスケープせず、そのまま出力する', () => {
      expect(saved).toContain('"develop_branch": "開発"')
    })
  })

  it('保存した内容を読み直した場合は、元と同じ設定になる', async () => {
    await explains('設定を保存する内容に変換し、読み直した場合のテストです。ブランチを含めて、元の設定と同じ内容になることを確認します。')
    const repositories = givenStepSync('develop_branch と release_branch を持つリポジトリがある', () => [{ owner: 'o', name: 'r', develop_branch: 'develop', release_branch: 'main' }])
    const config = whenStepSync('リポジトリを持つ設定を読み取る', () => withRepositories(repositories))
    const reloaded = whenStepSync('設定を保存する内容に変換し、読み直す', () => parseProjectConfig(parseJson(serializeProjectConfig(config))))
    thenStepSync('元の設定と同じ内容になる', () => {
      expect(reloaded).toEqual(config)
    })
  })
})

function parseJsonObject(text: string): Readonly<Record<string, JsonValue>> {
  const value = parseJson(text)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('オブジェクトではない')
  return Object.fromEntries(Object.entries(value))
}

describe('aggregationRepositoryReference', () => {
  it('集約先のリポジトリが未設定の場合は undefined、設定済みの場合は owner と名前の参照を返す', async () => {
    await explains('集約先のリポジトリの参照を求める関数（`aggregationRepositoryReference`）のテストです。未設定の場合は `undefined`、`a/b` を設定した場合は owner と名前を分けた参照を返すことを確認します。')
    const configs = givenStepSync('集約先が未設定の設定と、集約先に a/b を設定した設定がある', () => ({
      unset: sampleConfig(),
      set: parseProjectConfig({ ...sampleConfigData(), aggregation_repo: 'a/b' }),
    }))
    const references = whenStepSync('それぞれの設定から集約先のリポジトリの参照を求める', () => ({
      unset: aggregationRepositoryReference(configs.unset),
      set: aggregationRepositoryReference(configs.set),
    }))
    thenStepSync('未設定の場合は undefined、設定済みの場合は owner a と名前 b の参照を返す', () => {
      expect(references.unset).toBeUndefined()
      expect(references.set).toEqual({ owner: 'a', repository: 'b' })
    })
  })
})

describe('更新（コピーを作る）', () => {
  it('withAggregationRepository は、値を差し替えたコピーを返し、元の設定は変えない', async () => {
    await explains('集約先のリポジトリを差し替える関数（`withAggregationRepository`）のテストです。差し替えた値を持つ凍結したコピーを返し、元の設定は変更しないことを確認します。')
    const config = givenStepSync('集約先を設定していない設定がある', () => sampleConfig())
    const updated = whenStepSync('集約先を a/b に差し替える', () => withAggregationRepository(config, 'a/b'))
    thenStepSync('差し替えた凍結のコピーを返し、元の設定の集約先は未設定のまま', () => {
      expect(updated.aggregation_repo).toBe('a/b')
      expect(config.aggregation_repo).toBeUndefined()
      expect(Object.isFrozen(updated)).toBe(true)
    })
  })

  it('withAggregationRepository に undefined を渡した場合は、設定が外れ、保存する内容にも出力しない', async () => {
    await explains('集約先のリポジトリを設定済みの設定に、`undefined` を渡した場合のテストです。集約先の設定が外れ、保存する内容にも `aggregation_repo` が出力されないことを確認します。')
    const config = givenStepSync('集約先に a/b を設定した設定がある', () => parseProjectConfig({ ...sampleConfigData(), aggregation_repo: 'a/b' }))
    const updated = whenStepSync('集約先を外す', () => withAggregationRepository(config, undefined))
    const saved = whenStepSync('設定を保存する内容に変換する', () => serializeProjectConfig(updated))
    thenStepSync('集約先が外れ、保存する内容に aggregation_repo が含まれない', () => {
      expect(updated.aggregation_repo).toBeUndefined()
      expect(saved).not.toContain('aggregation_repo')
    })
  })

  it('保存する内容では、aggregation_repo をキーの末尾に置く（モデルの定義順）', async () => {
    await explains('集約先のリポジトリを設定した設定のテストです。保存する内容の最後のキーが、モデルの定義順どおり `aggregation_repo` になることを確認します。')
    const config = givenStepSync('集約先に a/b を設定した設定がある', () => withAggregationRepository(sampleConfig(), 'a/b'))
    const text = whenStepSync('設定を保存する内容に変換する', () => serializeProjectConfig(config))
    thenStepSync('最後のキーが aggregation_repo になる', () => {
      expect(Object.keys(parseJsonObject(text)).at(-1)).toBe('aggregation_repo')
    })
  })

  it('withRepositoryAppended は、末尾に追加したコピーを返し、元の設定は変えない', async () => {
    await explains('リポジトリを追加する関数（`withRepositoryAppended`）のテストです。末尾にリポジトリを追加した凍結のコピーを返し、元の設定のリポジトリの数は変わらないことを確認します。')
    const config = givenStepSync('リポジトリ test-repo と another-repo を持つ設定がある', () => sampleConfig())
    const extra = givenStepSync('追加するリポジトリ new がある', () => {
      const repository = withRepositories([{ owner: 'o', name: 'new' }]).repositories[0]
      expect(repository).toBeDefined()
      return repository
    })
    if (extra === undefined) return
    const updated = whenStepSync('設定にリポジトリ new を追加する', () => withRepositoryAppended(config, extra))
    thenStepSync('末尾に new を追加した凍結のコピーを返し、元の設定のリポジトリは 2 件のまま', () => {
      expect(updated.repositories.map(repository => repository.name)).toEqual(['test-repo', 'another-repo', 'new'])
      expect(config.repositories).toHaveLength(2)
      expect(Object.isFrozen(updated.repositories)).toBe(true)
    })
  })

  it('withRepositoryReplaced は、同じ owner と name の 1 件を差し替えたコピーを返し、元の設定は変えない', async () => {
    await explains('リポジトリを差し替える関数（`withRepositoryReplaced`）のテストです。同じ owner と name を持つ 1 件を差し替えた凍結のコピーを返し、元の設定は変更しないことを確認します。')
    const config = givenStepSync('リポジトリ test-repo と another-repo を持つ設定がある', () => sampleConfig())
    const edited = givenStepSync('develop_branch を edited に変えた test-repo がある', () => {
      const repository = withRepositories([{ owner: 'test-owner', name: 'test-repo', develop_branch: 'edited' }]).repositories[0]
      expect(repository).toBeDefined()
      return repository
    })
    if (edited === undefined) return
    const updated = whenStepSync('同じ owner と name のリポジトリを差し替える', () => withRepositoryReplaced(config, edited))
    thenStepSync('1 件目だけを差し替えた凍結のコピーを返し、元の設定は変わらない', () => {
      expect(updated.repositories.map(repository => repository.name)).toEqual(['test-repo', 'another-repo'])
      expect(updated.repositories[0]?.develop_branch).toBe('edited')
      expect(config.repositories[0]?.develop_branch).not.toBe('edited')
      expect(Object.isFrozen(updated.repositories)).toBe(true)
    })
  })

  it('withRepositoryReplaced は、同じリポジトリが存在しない場合は、元と同じ並びを返す', async () => {
    await explains('設定に存在しないリポジトリを渡した場合のテストです。差し替えと追加はせず、元と同じリポジトリの並びを返すことを確認します。')
    const config = givenStepSync('リポジトリ test-repo と another-repo を持つ設定がある', () => sampleConfig())
    const other = givenStepSync('設定に存在しないリポジトリ absent がある', () => {
      const repository = withRepositories([{ owner: 'o', name: 'absent' }]).repositories[0]
      expect(repository).toBeDefined()
      return repository
    })
    if (other === undefined) return
    const updated = whenStepSync('存在しないリポジトリで差し替える', () => withRepositoryReplaced(config, other))
    thenStepSync('元と同じ test-repo と another-repo の並びを返す', () => {
      expect(updated.repositories.map(repository => repository.name)).toEqual(['test-repo', 'another-repo'])
    })
  })

  it('withRepositoryReplaced は、同じ owner と name が重複していても、最初の 1 件だけを差し替える', async () => {
    await explains('同じ owner と name のリポジトリが 2 件ある設定のテストです。最初の 1 件だけを差し替え、2 件目はそのまま残すことを確認します。')
    const config = givenStepSync('同じ owner と name の dup を 2 件持つ設定がある', () => withRepositories([
      { owner: 'o', name: 'dup', develop_branch: 'first' },
      { owner: 'o', name: 'other' },
      { owner: 'o', name: 'dup', develop_branch: 'second' },
    ]))
    const edited = givenStepSync('develop_branch を edited に変えた dup がある', () => {
      const repository = withRepositories([{ owner: 'o', name: 'dup', develop_branch: 'edited' }]).repositories[0]
      expect(repository).toBeDefined()
      return repository
    })
    if (edited === undefined) return
    const updated = whenStepSync('dup のリポジトリを差し替える', () => withRepositoryReplaced(config, edited))
    thenStepSync('最初の dup だけを差し替え、2 件目の dup は残す', () => {
      expect(updated.repositories.map(repository => repository.develop_branch)).toEqual(['edited', undefined, 'second'])
    })
  })
})
