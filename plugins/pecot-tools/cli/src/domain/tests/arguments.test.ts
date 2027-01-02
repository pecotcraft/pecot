/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import type { AllowlistEntry, InputSpec } from '../allowlist.js'
import { TIMESTAMP_PATTERN } from '../allowlist.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { buildArguments, validateInput } from '../arguments.js'

testFeature('PT-MCP-COMMON')

/**
制御文字の代表。argv に載ると spawn が同期 throw する。
*/
const NUL = String.fromCodePoint(0)

function entryOf(overrides: Partial<AllowlistEntry> = {}): AllowlistEntry {
  return {
    toolName: 'test_tool',
    service: 'logs',
    subcommand: 'describe-log-groups',
    kind: 'read',
    jsonOutput: true,
    pagination: 'none',
    inputs: [],
    ...overrides,
  }
}

function inputOf(overrides: Partial<InputSpec> = {}): InputSpec {
  return { name: 'value', kind: 'string', required: false, awsFlag: '--value', ...overrides }
}

/**
awsFlag を持たない入力（位置引数・検証専用入力）。
*/
function bareInput(overrides: Partial<InputSpec> = {}): InputSpec {
  return { name: 'value', kind: 'string', required: false, ...overrides }
}

/**
shorthand（合成フラグ）と、その項目の取得元になる検証専用入力を持つエントリ。
*/
function shorthandEntry(): AllowlistEntry {
  return entryOf({
    service: 'athena',
    subcommand: 'start-query-execution',
    inputs: [
      bareInput({ name: 'database' }),
      bareInput({ name: 'catalog' }),
      {
        name: 'query_execution_context',
        kind: 'shorthand',
        required: false,
        awsFlag: '--query-execution-context',
        parts: [{ key: 'Database', from: 'database' }, { key: 'Catalog', from: 'catalog' }],
      },
    ],
  })
}

/**
shorthand-list（利用者がオブジェクトの配列で直接指定する入力）を持つエントリ。
*/
function shorthandListEntry(): AllowlistEntry {
  return entryOf({
    service: 'ec2',
    subcommand: 'describe-instances',
    inputs: [
      {
        name: 'filters',
        kind: 'shorthand-list',
        required: false,
        awsFlag: '--filters',
        elements: [
          { key: 'Name', field: 'name' },
          { key: 'Values', field: 'values', list: true },
        ],
      },
    ],
  })
}

describe('buildArguments', () => {
  it('引数を組み立てると、service と subcommand の後に --output json と --no-cli-pager を置く', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。入力が空の場合に、`logs describe-log-groups` の後ろへ `--output json` と `--no-cli-pager` が続く並びになることを確認します。')
    const entry = givenStepSync('入力を宣言していないエントリがある', () => entryOf())
    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, {}))
    thenStepSync('service と subcommand の後に --output json と --no-cli-pager が続く', () => {
      expect(arguments_).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('jsonOutput が false のコマンドでも、--no-cli-pager は常に付け、--output json は付けない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。高レベルコマンドの `s3 ls` のように `jsonOutput` が偽の場合に、`--output json` は付かず、`--no-cli-pager` だけが付くことを確認します。')
    // 高レベルコマンド（s3 ls）は --output json を受け付けない。
    const entry = givenStepSync('JSON 出力を持たない s3 ls のエントリがある', () =>
      entryOf({ service: 's3', subcommand: 'ls', jsonOutput: false }))
    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, {}))
    thenStepSync('--output json は付かず、--no-cli-pager だけが付く', () => {
      expect(arguments_).toEqual(['s3', 'ls', '--no-cli-pager'])
    })
  })

  it('profile と region を指定したときだけ、引数の末尾に付ける', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`profile` と `region` の両方、`profile` だけ、`region` だけを指定した場合に、指定したものだけが引数の末尾に付くことを確認します。')
    const entry = givenStepSync('入力を宣言していないエントリがある', () => entryOf())
    const both = whenStepSync('profile と region を指定して引数を組み立てる', () =>
      buildArguments(entry, {}, { profile: 'dev', region: 'ap-northeast-1' }))
    const profileOnly = whenStepSync('profile だけを指定して引数を組み立てる', () =>
      buildArguments(entry, {}, { profile: 'dev' }))
    const regionOnly = whenStepSync('region だけを指定して引数を組み立てる', () =>
      buildArguments(entry, {}, { region: 'us-east-1' }))
    thenStepSync('指定した profile と region だけが引数の末尾に付く', () => {
      expect(both).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager',
        '--profile', 'dev', '--region', 'ap-northeast-1',
      ])
      expect(profileOnly).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager', '--profile', 'dev',
      ])
      expect(regionOnly).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager', '--region', 'us-east-1',
      ])
    })
  })

  it('エントリが --profile を入力として宣言していても、引数の末尾に 1 回だけ付ける', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`aws_sso_login` のように入力側にも `--profile` を宣言したエントリで、同じフラグが 2 回並ばず、末尾の 1 回だけになることを確認します。')
    // aws_sso_login のように inputs 側へ --profile を宣言するエントリでも、共通入力は
    // 末尾の 1 本だけにする。awscli は後勝ちだが、同じフラグが 2 度並ぶため。
    const entry = givenStepSync('--profile を入力として宣言したエントリがある', () => entryOf({
      service: 'sso',
      subcommand: 'login',
      inputs: [inputOf({ name: 'profile', awsFlag: '--profile' })],
    }))

    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, { profile: 'dev' }, { profile: 'dev' }))
    thenStepSync('--profile が末尾に 1 回だけ付く', () => {
      expect(arguments_).toEqual([
        'sso', 'login', '--output', 'json', '--no-cli-pager', '--profile', 'dev',
      ])
    })
  })

  it('位置引数は、位置の番号の順にして、フラグより先に置く', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。位置の番号が 1、0 の順で宣言された入力を渡した場合に、番号の昇順で並び、`--bucket` などのフラグより前に置かれることを確認します。')
    // string-list の nargs は貪欲なので、位置引数を後ろに置くと awscli の argparse が取り違える。
    const entry = givenStepSync('位置引数とフラグの入力を宣言したエントリがある', () => entryOf({
      service: 'svc',
      subcommand: 'op',
      inputs: [
        bareInput({ name: 'second', positional: 1 }),
        inputOf({ name: 'bucket', awsFlag: '--bucket' }),
        bareInput({ name: 'first', positional: 0 }),
      ],
    }))

    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, { second: 'y', bucket: 'b', first: 'x' }))
    thenStepSync('位置引数が番号の昇順でフラグより前に並ぶ', () => {
      expect(arguments_).toEqual([
        'svc', 'op', 'x', 'y', '--bucket', 'b', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('boolean の入力は、true なら --flag、false なら --no-flag の形で渡す', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`descending` に `true` を渡した場合は `--descending`、`false` を渡した場合は `--no-descending` が引数に含まれることを確認します。')
    const entry = givenStepSync('boolean の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'descending', kind: 'boolean', awsFlag: '--descending' })] }))

    const enabled = whenStepSync('true を指定して引数を組み立てる', () => buildArguments(entry, { descending: true }))
    const disabled = whenStepSync('false を指定して引数を組み立てる', () => buildArguments(entry, { descending: false }))
    thenStepSync('true は --descending、false は --no-descending になる', () => {
      expect(enabled).toContain('--descending')
      expect(disabled).toContain('--no-descending')
    })
  })

  it('string-list の入力は、要素ごとに 1 つの引数として並べる', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`log_stream_names` に 2 つの要素を渡した場合に、フラグの後ろへ要素が 1 つずつ別の引数として並ぶことを確認します。')
    const entry = givenStepSync('string-list の入力を宣言したエントリがある', () => entryOf({
      inputs: [inputOf({ name: 'log_stream_names', kind: 'string-list', awsFlag: '--log-stream-names' })],
    }))

    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, { log_stream_names: ['a', 'b'] }))
    thenStepSync('フラグの後ろに要素が 1 つずつ別の引数として並ぶ', () => {
      expect(arguments_).toEqual([
        'logs', 'describe-log-groups', '--log-stream-names', 'a', 'b', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('integer の入力は、文字列に変換して引数に含める', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`max_items` に数値の `50` を渡した場合に、文字列の `50` が引数に含まれることを確認します。')
    const entry = givenStepSync('integer の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'max_items', kind: 'integer', awsFlag: '--max-items' })] }))

    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, { max_items: 50 }))
    thenStepSync('文字列の 50 が引数に含まれる', () => {
      expect(arguments_).toContain('50')
    })
  })

  it('入力が指定されていないときだけ、default の値を引数に補う', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。入力が空の場合は `string-list` と `enum` の既定値が引数に補われ、値を指定した場合は指定した値が使われることを確認します。')
    const entry = givenStepSync('既定値を持つ string-list と enum の入力を宣言したエントリがある', () => entryOf({
      inputs: [
        inputOf({ name: 'attribute_names', kind: 'string-list', awsFlag: '--attribute-names', default: ['All'] }),
        inputOf({ name: 'order_by', kind: 'enum', awsFlag: '--order-by', values: ['LogStreamName'], default: 'LogStreamName' }),
      ],
    }))

    const defaults = whenStepSync('入力なしで引数を組み立てる', () => buildArguments(entry, {}))
    const specified = whenStepSync('値を指定して引数を組み立てる', () =>
      buildArguments(entry, { attribute_names: ['QueueArn', 'VisibilityTimeout'] }))
    thenStepSync('入力が空なら既定値を補い、値を指定したらその値を使う', () => {
      expect(defaults).toEqual([
        'logs', 'describe-log-groups',
        '--attribute-names', 'All',
        '--order-by', 'LogStreamName',
        '--output', 'json', '--no-cli-pager',
      ])
      expect(specified).toContain('QueueArn')
    })
  })

  it('fixedArguments は、入力の引数の後、--output json の前に追加する', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`fixedArguments` に `--page-size 1000` を宣言したエントリで、入力の有無に関係なく、入力の引数の後、`--output json` の前にその引数が並ぶことを確認します。')
    const entry = givenStepSync('fixedArguments を宣言したエントリがある', () => entryOf({
      inputs: [inputOf({ name: 'max_items', kind: 'integer', awsFlag: '--max-items' })],
      fixedArguments: ['--page-size', '1000'],
    }))

    const withoutInput = whenStepSync('入力なしで引数を組み立てる', () => buildArguments(entry, {}))
    const withInput = whenStepSync('max_items を指定して引数を組み立てる', () => buildArguments(entry, { max_items: 5 }))
    thenStepSync('どちらも --output json の前に --page-size 1000 が並ぶ', () => {
      expect(withoutInput).toEqual([
        'logs', 'describe-log-groups', '--page-size', '1000', '--output', 'json', '--no-cli-pager',
      ])
      expect(withInput).toEqual([
        'logs', 'describe-log-groups', '--max-items', '5', '--page-size', '1000', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('awsFlag と positional のどちらも持たない入力は、引数に含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。検証専用の `overwrite` に `true` を渡した場合でも、引数にフラグが含まれないことを確認します。')
    // overwrite のような検証専用の入力。
    const entry = givenStepSync('検証専用の入力を宣言したエントリがある', () => entryOf({ inputs: [bareInput({ name: 'overwrite', kind: 'boolean' })] }))

    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, { overwrite: true }))
    thenStepSync('フラグが引数に含まれない', () => {
      expect(arguments_).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('引数にできない型の値は、無視して引数に含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。文字列を受ける入力にオブジェクトを渡した場合に、その入力が引数に含まれないことを確認します。')
    // 検証を通っていれば起きないが、buildArguments 単体では素通しさせない。
    const entry = givenStepSync('string の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'value' })] }))

    const arguments_ = whenStepSync('引数を組み立てる', () => buildArguments(entry, { value: { nested: true } }))
    thenStepSync('その入力が引数に含まれない', () => {
      expect(arguments_).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('位置引数が指定されていないときは、その位置の引数を含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`s3_uri` を指定しない場合は `s3 ls` だけになり、指定した場合は `s3://bucket/prefix/` が `s3 ls` の直後に置かれることを確認します。')
    const entry = givenStepSync('s3 ls の位置引数を宣言したエントリがある', () => entryOf({
      service: 's3',
      subcommand: 'ls',
      jsonOutput: false,
      inputs: [bareInput({ name: 's3_uri', kind: 's3-list-uri', positional: 0 })],
    }))

    const withoutUri = whenStepSync('位置引数なしで引数を組み立てる', () => buildArguments(entry, {}))
    const withUri = whenStepSync('位置引数を指定して引数を組み立てる', () =>
      buildArguments(entry, { s3_uri: 's3://bucket/prefix/' }))
    thenStepSync('指定しなければ s3 ls だけになり、指定すれば s3 ls の直後に置かれる', () => {
      expect(withoutUri).toEqual(['s3', 'ls', '--no-cli-pager'])
      expect(withUri).toEqual(['s3', 'ls', 's3://bucket/prefix/', '--no-cli-pager'])
    })
  })

  it('先頭が - の値は、--flag=value の 1 つの引数にして渡す', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`filter_pattern` が `-INFO` の場合は `--filter-pattern=-INFO` の 1 つの引数になり、`ERROR` のような通常の値は 2 つの引数になることを確認します。')
    // 別トークンで渡すと awscli の argparse が値をオプションとして読む。
    const entry = givenStepSync('filter_pattern の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'filter_pattern', awsFlag: '--filter-pattern' })] }))

    const dashed = whenStepSync('先頭が - の値で引数を組み立てる', () => buildArguments(entry, { filter_pattern: '-INFO' }))
    const plain = whenStepSync('通常の値で引数を組み立てる', () => buildArguments(entry, { filter_pattern: 'ERROR' }))
    thenStepSync('先頭が - の値は 1 つの引数になり、通常の値は 2 つの引数になる', () => {
      expect(dashed).toEqual([
        'logs', 'describe-log-groups', '--filter-pattern=-INFO', '--output', 'json', '--no-cli-pager',
      ])
      expect(plain).toEqual([
        'logs', 'describe-log-groups', '--filter-pattern', 'ERROR', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('末尾に付ける profile も、先頭が - の値なら --profile=値 の 1 つの引数にする', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`profile` に `-dev` を渡した場合に、`--profile=-dev` の 1 つの引数として末尾に付くことを確認します。')
    const entry = givenStepSync('入力を宣言していないエントリがある', () => entryOf())
    const arguments_ = whenStepSync('先頭が - の profile を指定して引数を組み立てる', () => buildArguments(entry, {}, { profile: '-dev' }))
    thenStepSync('--profile=-dev の 1 つの引数が末尾に付く', () => {
      expect(arguments_).toEqual([
        'logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager', '--profile=-dev',
      ])
    })
  })

  it('shorthand の入力は、値を指定した項目を Key=value の形で連結して渡す', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`database` と `catalog` を指定した場合は、`--query-execution-context` が `Database=…,Catalog=…` の形になることを確認します。')
    const entry = givenStepSync('shorthand の入力を宣言したエントリがある', () => shorthandEntry())
    const arguments_ = whenStepSync('database と catalog を指定して引数を組み立てる', () =>
      buildArguments(entry, { database: 'analytics', catalog: 'awsdatacatalog' }))
    thenStepSync('--query-execution-context が Database=…,Catalog=… の形になる', () => {
      expect(arguments_).toEqual([
        'athena', 'start-query-execution',
        '--query-execution-context', 'Database=analytics,Catalog=awsdatacatalog',
        '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand の項目のうち 1 つだけを指定したときも、その 1 つを引数に含める', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`catalog` だけを指定した場合に、`--query-execution-context` の値が `Catalog=awsdatacatalog` になることを確認します。')
    const entry = givenStepSync('shorthand の入力を宣言したエントリがある', () => shorthandEntry())
    const arguments_ = whenStepSync('catalog だけを指定して引数を組み立てる', () => buildArguments(entry, { catalog: 'awsdatacatalog' }))
    thenStepSync('--query-execution-context が Catalog=awsdatacatalog だけになる', () => {
      expect(arguments_).toEqual([
        'athena', 'start-query-execution',
        '--query-execution-context', 'Catalog=awsdatacatalog',
        '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand の項目を 1 つも指定していないときは、フラグごと引数に含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。shorthand の項目をどれも指定しない場合に、`--query-execution-context` が引数に含まれないことを確認します。')
    const entry = givenStepSync('shorthand の入力を宣言したエントリがある', () => shorthandEntry())
    const arguments_ = whenStepSync('項目を指定せずに引数を組み立てる', () => buildArguments(entry, {}))
    thenStepSync('--query-execution-context が引数に含まれない', () => {
      expect(arguments_).toEqual([
        'athena', 'start-query-execution', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand の入力名で直接値を指定しても、引数に含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。利用者が `query_execution_context` に `Database=injected` を直接渡した場合に、その値が引数に含まれないことを確認します。')
    // 合成の材料は parts の from だけ。利用者が shorthand 名で値を送っても素通ししない。
    const entry = givenStepSync('shorthand の入力を宣言したエントリがある', () => shorthandEntry())
    const arguments_ = whenStepSync('shorthand の入力名で直接値を指定して引数を組み立てる', () =>
      buildArguments(entry, { query_execution_context: 'Database=injected' }))
    thenStepSync('指定した値が引数に含まれない', () => {
      expect(arguments_).toEqual([
        'athena', 'start-query-execution', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand-list の入力は、配列全体を JSON の 1 つの引数にして渡す', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。2 件の条件を持つ `filters` を渡した場合に、`--filters` の値が `Name` と `Values` を持つ JSON の配列の 1 つの引数になることを確認します。')
    // list 項目は JSON の配列のまま載る（shorthand の `Values=a,b` 連結は使わない）。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const arguments_ = whenStepSync('2 件の条件を持つ filters を指定して引数を組み立てる', () => buildArguments(entry, {
      filters: [
        { name: 'instance-state-name', values: ['running', 'stopped'] },
        { name: 'tag:Name', values: ['order-api-01'] },
      ],
    }))
    thenStepSync('--filters の値が Name と Values を持つ JSON の配列の 1 つの引数になる', () => {
      expect(arguments_).toEqual([
        'ec2', 'describe-instances',
        '--filters',
        '[{"Name":"instance-state-name","Values":["running","stopped"]},{"Name":"tag:Name","Values":["order-api-01"]}]',
        '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand-list の入力は、要素のキーの順にかかわらず、宣言した順に JSON のキーを並べる', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`values` を `name` より先に書いた要素を渡した場合でも、JSON のキーが `Name`、`Values` の宣言順に並ぶことを確認します。')
    // 要素の中のキーの並びに依らず、elements の宣言順で JSON のキーが並ぶ。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const arguments_ = whenStepSync('values を name より先に書いた要素を指定して引数を組み立てる', () =>
      buildArguments(entry, { filters: [{ values: ['running'], name: 'state' }] }))
    thenStepSync('JSON のキーが Name、Values の宣言順に並ぶ', () => {
      expect(arguments_).toEqual([
        'ec2', 'describe-instances',
        '--filters', '[{"Name":"state","Values":["running"]}]',
        '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand-list の入力が空の配列のときは、フラグごと引数に含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`filters` に空の配列を渡した場合に、`--filters` が引数に含まれないことを確認します。')
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const arguments_ = whenStepSync('空の配列を指定して引数を組み立てる', () => buildArguments(entry, { filters: [] }))
    thenStepSync('--filters が引数に含まれない', () => {
      expect(arguments_).toEqual([
        'ec2', 'describe-instances', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand-list の入力が配列でないときは、フラグごと引数に含めない', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`filters` に文字列を渡した場合に、`--filters` が引数に含まれないことを確認します。')
    // 検証を通っていれば起きないが、buildArguments 単体では素通しさせない。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const arguments_ = whenStepSync('配列でない値を指定して引数を組み立てる', () =>
      buildArguments(entry, { filters: '[{"Name":"state"}]' }))
    thenStepSync('--filters が引数に含まれない', () => {
      expect(arguments_).toEqual([
        'ec2', 'describe-instances', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand-list の要素のうち、値を持たないものは JSON から除外する', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。文字列の要素、空のオブジェクト、`values` が空の配列の要素だけを渡した場合に、`--filters` が引数に含まれないことを確認します。')
    // 非オブジェクトの要素・空の要素・list 項目が空配列の要素は JSON に残らない。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const arguments_ = whenStepSync('値を持たない要素だけを指定して引数を組み立てる', () => buildArguments(entry, {
      filters: ['Name=state', {}, { values: [] }],
    }))
    thenStepSync('--filters が引数に含まれない', () => {
      expect(arguments_).toEqual([
        'ec2', 'describe-instances', '--output', 'json', '--no-cli-pager',
      ])
    })
  })

  it('shorthand-list の項目値に , = { } を含んでいても、JSON の文字列として渡す', async () => {
    await explains('awscli に渡す引数を組み立てる `buildArguments` のテストです。`a,b` や `c={d}` のように区切り文字を含む値を渡した場合に、そのまま JSON の文字列に入り、`--filters` の 1 つの引数になることを確認します。')
    // 組み立てが JSON.stringify なので区切り文字の解釈が無く、`,` を含むタグ値も渡せる。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const arguments_ = whenStepSync('区切り文字を含む値を指定して引数を組み立てる', () => buildArguments(entry, {
      filters: [{ name: 'tag:Name', values: ['a,b', 'c={d}'] }],
    }))
    thenStepSync('値がそのまま JSON の文字列に入り、--filters の 1 つの引数になる', () => {
      expect(arguments_).toEqual([
        'ec2', 'describe-instances',
        '--filters', '[{"Name":"tag:Name","Values":["a,b","c={d}"]}]',
        '--output', 'json', '--no-cli-pager',
      ])
    })
  })
})

describe('validateInput', () => {
  it('必須の入力が指定されていないときは、invalid-input を返す', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。必須の `function_name` を指定しない場合に、種類が `invalid-input` で、メッセージに `function_name` を含む失敗を返すことを確認します。')
    const entry = givenStepSync('必須の function_name の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'function_name', required: true })] }))

    const failure = whenStepSync('入力を検証する', () => validateInput(entry, {}))
    thenStepSync('種類が invalid-input で、メッセージに function_name を含む失敗を返す', () => {
      expect(failure).toMatchObject({ kind: 'invalid-input' })
      expect(failure?.message).toContain('function_name')
    })
  })

  it('任意の入力が指定されていなくても、検証を通す', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。必須でない入力を指定しない場合に、失敗を返さず `undefined` を返すことを確認します。')
    const entry = givenStepSync('任意の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf()] }))
    const failure = whenStepSync('入力を検証する', () => validateInput(entry, {}))
    thenStepSync('失敗を返さない', () => {
      expect(failure).toBeUndefined()
    })
  })

  it('フラグを持たない string の入力は、先頭が - の値を拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。位置引数のようにフラグを持たない入力に `--debug` を渡した場合は、`-` で始まることを示すエラーを返し、`ok` のような通常の値は通すことを確認します。')
    // 位置引数・検証専用入力には `--flag=value` の逃がし先が無い。
    const entry = givenStepSync('フラグを持たない string の入力を宣言したエントリがある', () => entryOf({ inputs: [bareInput()] }))

    const dashed = whenStepSync('先頭が - の値を検証する', () => validateInput(entry, { value: '--debug' }))
    const plain = whenStepSync('通常の値を検証する', () => validateInput(entry, { value: 'ok' }))
    thenStepSync('先頭が - の値にはエラーを返し、通常の値は通す', () => {
      expect(dashed?.message).toContain('\'-\'')
      expect(plain).toBeUndefined()
    })
  })

  it('位置引数は、awsFlag を持っていても、先頭が - の値を拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`awsFlag` を持つ位置引数の `s3_uri` に `-x` を渡した場合に、`-` で始まることを示すエラーを返すことを確認します。')
    const entry = givenStepSync('位置引数の s3_uri を宣言したエントリがある', () => entryOf({ inputs: [bareInput({ name: 's3_uri', kind: 's3-list-uri', positional: 0 })] }))

    const failure = whenStepSync('先頭が - の値を検証する', () => validateInput(entry, { s3_uri: '-x' }))
    thenStepSync('先頭が - であることを示すエラーを返す', () => {
      expect(failure?.message).toContain('\'-\'')
    })
  })

  it('フラグで渡す string の入力は、先頭が - の値を受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。CloudWatch Logs の除外パターンである `-INFO` を `filter_pattern` へ渡した場合は、エラーを返さないことを確認します。')
    // CloudWatch Logs の除外パターン（-INFO）。組み立ては --flag=value の 1 トークン形になる。
    const entry = givenStepSync('フラグを持つ filter_pattern の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'filter_pattern', awsFlag: '--filter-pattern' })] }))

    const failure = whenStepSync('先頭が - の値を検証する', () => validateInput(entry, { filter_pattern: '-INFO' }))
    thenStepSync('失敗を返さない', () => {
      expect(failure).toBeUndefined()
    })
  })

  it('string-list の入力は、要素のどれかの先頭が - なら拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`names` の要素に `--debug` を含めた場合は、`-` で始まることを示すエラーを返し、通常の値だけなら通すことを確認します。')
    const entry = givenStepSync('string-list の names の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'names', kind: 'string-list' })] }))

    const dashed = whenStepSync('先頭が - の要素を検証する', () => validateInput(entry, { names: ['ok', '--debug'] }))
    const plain = whenStepSync('通常の要素を検証する', () => validateInput(entry, { names: ['ok', 'fine'] }))
    thenStepSync('先頭が - の要素にはエラーを返し、通常の要素は通す', () => {
      expect(dashed?.message).toContain('\'-\'')
      expect(plain).toBeUndefined()
    })
  })

  it('integer の入力は、整数であることと min と max の範囲内であることを検証する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。範囲が 1 から 10000 の `limit` に対して、`100` は通し、小数、範囲外の値、文字列の `10` には、それぞれ原因を示すエラーを返すことを確認します。')
    const entry = givenStepSync('範囲が 1 から 10000 の integer の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'limit', kind: 'integer', min: 1, max: 10_000 })] }))

    const valid = whenStepSync('範囲内の整数を検証する', () => validateInput(entry, { limit: 100 }))
    const fraction = whenStepSync('小数を検証する', () => validateInput(entry, { limit: 1.5 }))
    const belowMin = whenStepSync('最小値より小さい値を検証する', () => validateInput(entry, { limit: 0 }))
    const aboveMax = whenStepSync('最大値より大きい値を検証する', () => validateInput(entry, { limit: 10_001 }))
    const text = whenStepSync('文字列を検証する', () => validateInput(entry, { limit: '10' }))
    thenStepSync('範囲内の整数は通し、小数、範囲外の値、文字列にはそれぞれ原因を示すエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(fraction?.message).toContain('must be an integer')
      expect(belowMin?.message).toContain('must be at least 1')
      expect(aboveMax?.message).toContain('must be at most 10000')
      expect(text?.message).toContain('must be an integer')
    })
  })

  it('enum の入力は、values に含まれる値だけを受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`LastEventTime` は通し、`values` に含まれない `Other` と文字列でない `7` は、エラーを返すことを確認します。')
    const entry = givenStepSync('values を持つ enum の入力を宣言したエントリがある', () => entryOf({
      inputs: [inputOf({ name: 'order_by', kind: 'enum', values: ['LogStreamName', 'LastEventTime'] })],
    }))

    const valid = whenStepSync('values に含まれる値を検証する', () => validateInput(entry, { order_by: 'LastEventTime' }))
    const other = whenStepSync('values に含まれない値を検証する', () => validateInput(entry, { order_by: 'Other' }))
    const number = whenStepSync('文字列でない値を検証する', () => validateInput(entry, { order_by: 7 }))
    thenStepSync('values に含まれる値は通し、含まれない値と文字列でない値にはエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(other?.message).toContain('order_by')
      expect(number?.message).toContain('must be a string')
    })
  })

  it('values を持たない enum の入力は、どの値も拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`values` を宣言していない `enum` の入力に `LogStreamName` を渡した場合に、種類が `invalid-input` の失敗を返すことを確認します。')
    const entry = givenStepSync('values を持たない enum の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'order_by', kind: 'enum' })] }))

    const failure = whenStepSync('入力を検証する', () => validateInput(entry, { order_by: 'LogStreamName' }))
    thenStepSync('種類が invalid-input の失敗を返す', () => {
      expect(failure?.kind).toBe('invalid-input')
    })
  })

  it('boolean の入力は、真偽値だけを受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`false` は通し、文字列の `true` は、`must be true or false` を含むエラーで拒否することを確認します。')
    const entry = givenStepSync('boolean の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'overwrite', kind: 'boolean' })] }))

    const valid = whenStepSync('真偽値を検証する', () => validateInput(entry, { overwrite: false }))
    const text = whenStepSync('文字列を検証する', () => validateInput(entry, { overwrite: 'true' }))
    thenStepSync('真偽値は通し、文字列にはエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(text?.message).toContain('must be true or false')
    })
  })

  it('string と string-list の入力に、文字列でない値を渡すと拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`string` の入力に数値を渡した場合と、`string-list` の入力に文字列や数値の要素を渡した場合に、型が不正であることを示すエラーを返すことを確認します。')
    const stringEntry = givenStepSync('string の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf()] }))
    const listEntry = givenStepSync('string-list の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'names', kind: 'string-list' })] }))
    const number = whenStepSync('string に数値を検証する', () => validateInput(stringEntry, { value: 1 }))
    const text = whenStepSync('string-list に文字列を検証する', () => validateInput(listEntry, { names: 'a' }))
    const numbers = whenStepSync('string-list に数値の要素を検証する', () => validateInput(listEntry, { names: [1] }))
    thenStepSync('string に数値、string-list に文字列や数値の要素を渡すと、型が不正であることを示すエラーを返す', () => {
      expect(number?.message).toContain('must be a string')
      expect(text?.message).toContain('must be an array of strings')
      expect(numbers?.message).toContain('must be an array of strings')
    })
  })

  it('pattern を持つ string の入力は、書式に合わない値を拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。書式を指定した `queue_url` で、`https://` で始まる値は通し、`http://` で始まる値は `invalid format` を含むエラーで拒否することを確認します。')
    const entry = givenStepSync('書式を指定した queue_url の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'queue_url', pattern: /^https:\/\// })] }))

    const valid = whenStepSync('書式に合う値を検証する', () => validateInput(entry, { queue_url: 'https://sqs.example/q' }))
    const invalid = whenStepSync('書式に合わない値を検証する', () => validateInput(entry, { queue_url: 'http://sqs.example/q' }))
    thenStepSync('書式に合う値は通し、合わない値には invalid format を含むエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(invalid?.message).toContain('invalid format')
    })
  })

  it('exclusive に指定した入力を同時に渡すと、拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`names` と `prefix` を排他にした場合は、片方だけなら通し、両方を指定すると `cannot be combined` を含むエラーを返すことを確認します。')
    const entry = givenStepSync('names と prefix を排他にしたエントリがある', () => entryOf({
      inputs: [inputOf({ name: 'names', kind: 'string-list' }), inputOf({ name: 'prefix' })],
      exclusive: [['names', 'prefix']],
    }))

    const single = whenStepSync('片方だけを検証する', () => validateInput(entry, { names: ['a'] }))
    const both = whenStepSync('両方を検証する', () => validateInput(entry, { names: ['a'], prefix: 'p' }))
    thenStepSync('片方だけなら通し、両方なら cannot be combined を含むエラーを返す', () => {
      expect(single).toBeUndefined()
      expect(both?.message).toContain('cannot be combined')
    })
  })

  it('s3-list-uri の入力は、s3:// で始まる値だけを受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`s3://bucket` と `s3://bucket/prefix/` は通し、ローカルパスの `/local/path` は `s3://` を含むエラーで拒否することを確認します。')
    const entry = givenStepSync('s3-list-uri の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 's3_uri', kind: 's3-list-uri' })] }))

    const bucket = whenStepSync('バケットの URI を検証する', () => validateInput(entry, { s3_uri: 's3://bucket' }))
    const prefix = whenStepSync('prefix 付きの URI を検証する', () => validateInput(entry, { s3_uri: 's3://bucket/prefix/' }))
    const local = whenStepSync('ローカルパスを検証する', () => validateInput(entry, { s3_uri: '/local/path' }))
    thenStepSync('s3:// で始まる値は通し、ローカルパスには s3:// を含むエラーを返す', () => {
      expect(bucket).toBeUndefined()
      expect(prefix).toBeUndefined()
      expect(local?.message).toContain('s3://')
    })
  })

  it('shorthand の項目値に , = { } を含むときは、拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`database` などに `a,Catalog=x` や `x=y` のような区切り文字を含む値を渡した場合は、種類が `invalid-input` の失敗を返すことを確認します。')
    // 素通しすると `OutputLocation=s3://b/p,ExpectedBucketOwner=…` のように宣言外のキーを
    // 足せる（実 awscli が受理することを確認済み）。
    const entry = givenStepSync('shorthand の入力を宣言したエントリがある', () => shorthandEntry())

    const valid = whenStepSync('通常の値を検証する', () => validateInput(entry, { database: 'analytics' }))
    const comma = whenStepSync(', を含む値を検証する', () => validateInput(entry, { database: 'a,Catalog=x' }))
    const equals = whenStepSync('= を含む値を検証する', () => validateInput(entry, { catalog: 'x=y' }))
    const brace = whenStepSync('{ } を含む値を検証する', () => validateInput(entry, { catalog: 'x{y}' }))
    thenStepSync('通常の値は通し、区切り文字を含む値には invalid-input の失敗を返す', () => {
      expect(valid).toBeUndefined()
      expect(comma?.message).toContain(', = { }')
      expect(equals?.kind).toBe('invalid-input')
      expect(brace?.kind).toBe('invalid-input')
    })
  })

  it('shorthand の項目が = を許可するときは、= を受け付け、, { } を拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`allowsEquals` を宣言した項目に `s3://b/dt=1/` を渡した場合は受け付け、`,`、`{`、`}` を含む値を渡した場合は、種類が `invalid-input` の失敗を返すことを確認します。')
    const entry = givenStepSync('= を許可する shorthand の項目を宣言したエントリがある', () => entryOf({
      inputs: [
        bareInput({ name: 'output_location' }),
        {
          name: 'result_configuration',
          kind: 'shorthand',
          required: false,
          awsFlag: '--result-configuration',
          parts: [{ key: 'OutputLocation', from: 'output_location', allowsEquals: true }],
        },
      ],
    }))

    const equals = whenStepSync('= を含む値を検証する', () => validateInput(entry, { output_location: 's3://b/dt=1/' }))
    const rejected = whenStepSync(', { } のどれかと = を含む値を検証する', () =>
      ['s3://b/dt=1,Key=x', 's3://b/dt=1{', 's3://b/dt=1}'].map(value => validateInput(entry, { output_location: value })))
    thenStepSync('= を含む値は通し、, { } を含む値には invalid-input の失敗を返す', () => {
      expect(equals).toBeUndefined()
      expect(rejected.map(failure => failure?.kind)).toEqual(['invalid-input', 'invalid-input', 'invalid-input'])
      expect(rejected[0]?.message).toContain('must not contain , { }:')
    })
  })

  it('shorthand の入力名で直接値を指定しても、検証では読まない', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`query_execution_context` に `Database=a,Catalog=b` を直接渡した場合に、その値を検証の対象にせず、エラーを返さないことを確認します。')
    // 利用者が shorthand 名で値を送っても、見るのは項目の from だけ。検証と組み立ての両方で同じ。
    const entry = givenStepSync('shorthand の入力を宣言したエントリがある', () => shorthandEntry())
    const failure = whenStepSync('shorthand の入力名で直接値を検証する', () =>
      validateInput(entry, { query_execution_context: 'Database=a,Catalog=b' }))
    thenStepSync('失敗を返さない', () => {
      expect(failure).toBeUndefined()
    })
  })

  it('values を持つ string-list の入力は、各要素が values の中にあるか検証する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`statistics` に `Sum` と `Average` を渡した場合は通し、`values` に含まれない `Bogus` を含む場合は、メッセージに `Bogus` を含むエラーを返すことを確認します。')
    // awscli は列挙をクライアント側で検証しない（--statistics Bogus も構文としては通る）。
    const entry = givenStepSync('values を持つ string-list の statistics の入力を宣言したエントリがある', () => entryOf({
      inputs: [inputOf({
        name: 'statistics',
        kind: 'string-list',
        values: ['Sum', 'Average'],
      })],
    }))

    const valid = whenStepSync('values に含まれる要素を検証する', () => validateInput(entry, { statistics: ['Sum', 'Average'] }))
    const invalid = whenStepSync('values に含まれない要素を検証する', () => validateInput(entry, { statistics: ['Sum', 'Bogus'] }))
    thenStepSync('values に含まれる要素は通し、含まれない要素には Bogus を含むエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(invalid?.message).toContain('Bogus')
    })
  })

  it('shorthand-list の入力は、オブジェクトの配列だけを受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`name` と `values` を持つオブジェクトの配列は通し、文字列、文字列の配列、配列の配列は、型が不正であることを示すエラーで拒否することを確認します。')
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())

    const valid = whenStepSync('オブジェクトの配列を検証する', () =>
      validateInput(entry, { filters: [{ name: 'state', values: ['running'] }] }))
    const text = whenStepSync('文字列を検証する', () => validateInput(entry, { filters: 'Name=state' }))
    const texts = whenStepSync('文字列の配列を検証する', () => validateInput(entry, { filters: ['Name=state'] }))
    const nested = whenStepSync('配列の配列を検証する', () => validateInput(entry, { filters: [['state']] }))
    thenStepSync('オブジェクトの配列は通し、文字列、文字列の配列、配列の配列には型が不正であることを示すエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(text?.message).toContain('must be an array of objects')
      expect(texts?.message).toContain('must be an object')
      expect(nested?.message).toContain('must be an object')
    })
  })

  it('shorthand-list の要素は、項目の型が合わないときと values が空のときに拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`name` に数値、`values` に文字列を渡した場合は型のエラーを返し、`values` が空の配列の場合は `at least one value` を含むエラーを返すことを確認します。')
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())

    const name = whenStepSync('name に数値を検証する', () => validateInput(entry, { filters: [{ name: 7, values: ['a'] }] }))
    const values = whenStepSync('values に文字列を検証する', () =>
      validateInput(entry, { filters: [{ name: 'state', values: 'a' }] }))
    const empty = whenStepSync('values に空の配列を検証する', () =>
      validateInput(entry, { filters: [{ name: 'state', values: [] }] }))
    thenStepSync('型が合わない項目には型のエラーを返し、values が空なら at least one value を含むエラーを返す', () => {
      expect(name?.message).toContain('must be a string')
      expect(values?.message).toContain('must be an array of strings')
      expect(empty?.message).toContain('at least one value')
    })
  })

  it('shorthand-list の要素の項目値が空文字のときは、拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`name` や `values` の要素に空文字を渡した場合に、`must not be empty` を含むエラーを返すことを確認します。')
    // 空文字は awscli が空値として解釈する。通常項目と list 項目の双方で弾く。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())

    const name = whenStepSync('name に空文字を検証する', () => validateInput(entry, { filters: [{ name: '' }] }))
    const values = whenStepSync('values に空文字を検証する', () =>
      validateInput(entry, { filters: [{ name: 'state', values: [''] }] }))
    thenStepSync('name と values のどちらも must not be empty を含むエラーを返す', () => {
      expect(name?.message).toContain('must not be empty')
      expect(values?.message).toContain('must not be empty')
    })
  })

  it('shorthand-list の要素の項目値に , = { } を含んでいても、受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`a,b`、`a=b`、`a{b}` のように区切り文字を含む値を渡した場合に、JSON として組み立てるためエラーを返さないことを確認します。')
    // JSON 組み立てでは区切り文字が構文へ漏れないので、`,` を含むタグ値も通す。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())

    const comma = whenStepSync(', を含む値を検証する', () =>
      validateInput(entry, { filters: [{ name: 'tag:Name', values: ['a,b'] }] }))
    const equals = whenStepSync('= を含む値を検証する', () => validateInput(entry, { filters: [{ name: 'a=b' }] }))
    const brace = whenStepSync('{ } を含む値を検証する', () => validateInput(entry, { filters: [{ name: 'a{b}' }] }))
    thenStepSync('どの値も失敗を返さない', () => {
      expect(comma).toBeUndefined()
      expect(equals).toBeUndefined()
      expect(brace).toBeUndefined()
    })
  })

  it('制御文字を含む値は、string、string-list、shorthand-list のどの入力でも拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。NUL 文字を含む値を `string`、`string-list`、`shorthand-list` の入力へ渡した場合に、`control characters` を含むエラーを返すことを確認します。')
    // argv に NUL を載せると spawn が同期 throw し、ExecutionResult を伴わない応答になる。
    const stringEntry = givenStepSync('string の log_group_name の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'log_group_name' })] }))
    const listEntry = givenStepSync('string-list の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'names', kind: 'string-list' })] }))
    const listValue = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())

    const string = whenStepSync('string に制御文字を検証する', () =>
      validateInput(stringEntry, { log_group_name: `g${NUL}x` }))
    const list = whenStepSync('string-list に制御文字を検証する', () => validateInput(listEntry, { names: [`a${NUL}b`] }))
    const listName = whenStepSync('shorthand-list の name に制御文字を検証する', () =>
      validateInput(listValue, { filters: [{ name: `state${NUL}` }] }))
    const listValues = whenStepSync('shorthand-list の values に制御文字を検証する', () =>
      validateInput(listValue, { filters: [{ name: 'state', values: [`a${NUL}`] }] }))
    thenStepSync('どの入力でも control characters を含むエラーを返す', () => {
      expect(string?.message).toContain('control characters')
      expect(list?.kind).toBe('invalid-input')
      expect(listName?.message).toContain('control characters')
      expect(listValues?.message).toContain('control characters')
    })
  })

  it('shorthand-list の要素が空のオブジェクトのときは、拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`filters` に空のオブジェクトを渡した場合に、`name / values` の指定を求めるエラーを返すことを確認します。')
    // 空の要素を渡すと awscli が空の JSON オブジェクトを受け取り、意図しない絞り込みになる。
    const entry = givenStepSync('shorthand-list の入力を宣言したエントリがある', () => shorthandListEntry())
    const failure = whenStepSync('空のオブジェクトを検証する', () => validateInput(entry, { filters: [{}] }))
    thenStepSync('name / values の指定を求めるエラーを返す', () => {
      expect(failure?.message).toContain('name / values')
    })
  })

  it('TIMESTAMP_PATTERN は、タイムゾーンを含む ISO 8601 の日時だけを受け付ける', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`Z` や `+09:00` を含む日時は通し、タイムゾーンのない日時と epoch ミリ秒は `invalid format` を含むエラーで拒否することを確認します。')
    // タイムゾーンを欠いた形と epoch ミリ秒は description が示す書式の外にある。
    const entry = givenStepSync('TIMESTAMP_PATTERN を書式にした start_time の入力を宣言したエントリがある', () => entryOf({ inputs: [inputOf({ name: 'start_time', pattern: TIMESTAMP_PATTERN })] }))

    const utc = whenStepSync('Z 付きの日時を検証する', () => validateInput(entry, { start_time: '2026-09-01T00:00:00Z' }))
    const offset = whenStepSync('オフセット付きの日時を検証する', () =>
      validateInput(entry, { start_time: '2026-09-01T09:00:00+09:00' }))
    const local = whenStepSync('タイムゾーンのない日時を検証する', () =>
      validateInput(entry, { start_time: '2026-09-01T00:00:00' }))
    const epoch = whenStepSync('epoch ミリ秒を検証する', () => validateInput(entry, { start_time: '1756684800000' }))
    thenStepSync('タイムゾーン付きの日時は通し、タイムゾーンのない日時と epoch ミリ秒には invalid format を含むエラーを返す', () => {
      expect(utc).toBeUndefined()
      expect(offset).toBeUndefined()
      expect(local?.message).toContain('invalid format')
      expect(epoch?.message).toContain('invalid format')
    })
  })

  it('profile と region に不正な値を渡すと、入力の検証で拒否する', async () => {
    await explains('ツールの入力を検証する `validateInput` のテストです。`dev-1` は通し、空白を含む `profile` と、`tokyo` のような不正な `region` は、入力名を含むエラーで拒否することを確認します。')
    const entry = givenStepSync('入力を宣言していないエントリがある', () => entryOf())

    const valid = whenStepSync('正しい profile を検証する', () => validateInput(entry, { profile: 'dev-1' }))
    const profile = whenStepSync('不正な profile を検証する', () => validateInput(entry, { profile: 'dev account' }))
    const region = whenStepSync('不正な region を検証する', () => validateInput(entry, { region: 'tokyo' }))
    thenStepSync('正しい profile は通し、不正な profile と region には入力名を含むエラーを返す', () => {
      expect(valid).toBeUndefined()
      expect(profile?.message).toContain('profile')
      expect(region?.message).toContain('region')
    })
  })
})
