import { describe, expect, it } from 'vitest'

import {
  ALLOWLIST,
  findAllowlistEntry,
  PROFILE_INPUT,
  REGION_INPUT,
  type AllowlistEntry,
} from '../allowlist.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_sts_get_caller_identity',
  service: 'sts',
  subcommand: 'get-caller-identity',
  kind: 'read',
  jsonOutput: true,
  pagination: 'none',
  inputs: [],
}

/**
tools/list のツールのうち、awscli コマンドを包む 22 件を、期待する並びで並べたもの。

tools/list の先頭にある SSO の 2 件は許可リストに入れない。
awscli を 1 回起動して出力を返す形ではなく、tests/integration/real-awscli.test.ts が全件を実 awscli へ通すため。
tools/list の並びは「SSO 2 件 + この 22 件」になる。
*/
const EXPECTED_ORDER: readonly string[] = [
  'aws_sts_get_caller_identity',
  'aws_lambda_list_functions',
  'aws_lambda_get_function_configuration',
  'aws_lambda_list_event_source_mappings',
  'aws_logs_describe_log_groups',
  'aws_logs_describe_log_streams',
  'aws_logs_get_log_events',
  'aws_logs_filter_log_events',
  'aws_cloudwatch_get_metric_statistics',
  'aws_sqs_list_queues',
  'aws_sqs_get_queue_attributes',
  'aws_athena_start_query_execution',
  'aws_athena_get_query_execution',
  'aws_athena_get_query_results',
  'aws_s3_ls',
  'aws_rds_describe_events',
  'aws_rds_describe_db_clusters',
  'aws_rds_describe_db_instances',
  'aws_scheduler_list_schedules',
  'aws_scheduler_get_schedule',
  'aws_ecr_describe_images',
  'aws_ec2_describe_instances',
]

describe('findAllowlistEntry', () => {
  it('許可リストとして渡したエントリを、ツール名で検索できる', async () => {
    await explains('許可リストからツール名でエントリを検索する `findAllowlistEntry` のテストです。第 2 引数としてエントリの一覧を渡した場合は、`aws_sts_get_caller_identity` のエントリが返されることを確認します。')
    const entries = givenStepSync('許可リストとして sts のエントリを 1 件だけ渡す準備がある', () => [ENTRY])
    const entry = whenStepSync('ツール名 aws_sts_get_caller_identity でエントリを検索する', () => findAllowlistEntry('aws_sts_get_caller_identity', entries))
    thenStepSync('渡したエントリを返す', () => {
      expect(entry).toBe(ENTRY)
    })
  })

  it('渡した許可リストに存在しないツール名を検索すると、undefined を返す', async () => {
    await explains('許可リストからツール名でエントリを検索する `findAllowlistEntry` のテストです。渡したエントリの一覧に存在しないツール名を指定した場合に、`undefined` を返すことを確認します。')
    const entries = givenStepSync('許可リストとして sts のエントリを 1 件だけ渡す準備がある', () => [ENTRY])
    const entry = whenStepSync('リストに存在しないツール名を検索する', () => findAllowlistEntry('aws_lambda_list_functions', entries))
    thenStepSync('undefined を返す', () => {
      expect(entry).toBeUndefined()
    })
  })

  it('ツール名だけを渡して検索すると、組み込みの許可リスト ALLOWLIST から検索する', async () => {
    await explains('許可リストからツール名でエントリを検索する `findAllowlistEntry` のテストです。ツール名だけを渡した場合に、`aws_sts_get_caller_identity` のエントリが返り、存在しない `aws_sso_login` では `undefined` が返ることを確認します。')
    const toolNames = givenStepSync('組み込みの許可リストにある sts のツール名と、許可リストにない SSO のツール名がある', () => ({
      listed: 'aws_sts_get_caller_identity',
      unlisted: 'aws_sso_login',
    }))
    const found = whenStepSync('ツール名だけを渡して sts のツールを検索する', () => findAllowlistEntry(toolNames.listed))
    const missing = whenStepSync('ツール名だけを渡して SSO のツールを検索する', () => findAllowlistEntry(toolNames.unlisted))
    thenStepSync('sts のエントリを返し、SSO のツールには undefined を返す', () => {
      expect(found?.service).toBe('sts')
      expect(missing).toBeUndefined()
    })
  })
})

describe('ALLOWLIST', () => {
  it('ALLOWLIST は、awscli コマンドの 22 件を期待する並びで並べ、SSO のツールを含めない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。ツール名の並びが、期待する awscli コマンドの並びと同じ順序で一致することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    const names = whenStepSync('許可リストのツール名を順に取り出す', () => allowlist.map(entry => entry.toolName))
    thenStepSync('awscli コマンドの 22 件を期待する並びで返す', () => {
      expect(names).toEqual(EXPECTED_ORDER)
    })
  })

  it('ALLOWLIST のツール名は、重複しない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリのツール名が重複せず、ツール名の種類の数がエントリの数と一致することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    const uniqueCount = whenStepSync('ツール名の種類の数を数える', () => new Set(allowlist.map(entry => entry.toolName)).size)
    thenStepSync('種類の数がエントリの数と一致する', () => {
      expect(uniqueCount).toBe(ALLOWLIST.length)
    })
  })

  it('ALLOWLIST のツール名は aws_<service>_<subcommand> の形で、入力名に aws を含まない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリで、ツール名が `aws_<service>_<subcommand>`（サブコマンドのハイフンはアンダースコア）と一致し、入力名に `aws` が含まれないことを確認します。')
    // 接頭辞 aws_ は「どの CLI を包んだツールか」を名前で示す。aws 以外の CLI を足すときは
    // 別の接頭辞で同居させる。入力名は AWS API のパラメータ名を写すので aws は現れない。
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('どのエントリもツール名が aws_<service>_<subcommand> の形で、入力名に aws を含まない', () => {
      for (const entry of allowlist) {
        const subcommand = entry.subcommand.replaceAll('-', '_')
        expect(entry.toolName).toBe(`aws_${entry.service}_${subcommand}`)
        for (const input of entry.inputs) expect(input.name).not.toContain('aws')
      }
    })
  })

  it('ALLOWLIST の位置引数は、0 から始まる連番で宣言する', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリで、位置引数の位置が 0 から始まる連番になっていることを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('どのエントリも位置引数の位置が 0 から始まる連番になっている', () => {
      for (const entry of allowlist) {
        const positions = entry.inputs
          .map(input => input.positional)
          .filter(position => position !== undefined)
        // 位置は 0 始まりの連番でなければ argv の並びが決まらない。
        expect(positions.toSorted((left, right) => left - right))
          .toEqual(Array.from({ length: positions.length }, (_, index) => index))
      }
    })
  })

  it('shorthand の入力は、同じエントリに存在する入力だけを構成要素として参照する', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。種類が `shorthand` の入力のすべてで、構成要素が空でなく、参照先の入力名が同じエントリに存在することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('shorthand の入力は構成要素が空でなく、参照先が同じエントリの入力に存在する', () => {
      for (const entry of allowlist) {
        const names = new Set(entry.inputs.map(input => input.name))
        const shorthandInputs = entry.inputs.filter(candidate => candidate.kind === 'shorthand')
        for (const input of shorthandInputs) {
          expect(input.parts ?? []).not.toEqual([])
          const shorthandInputParts = input.parts ?? []
          for (const part of shorthandInputParts) {
            expect(names, `${entry.toolName}.${input.name}`).toContain(part.from)
          }
        }
      }
    })
  })

  it('shorthand-list の入力は、elements と awsFlag を持ち、parts を持たない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。種類が `shorthand-list` の入力のすべてで、`elements` と `awsFlag` が定義され、`parts` が定義されていないことを確認します。')
    // shorthand（合成項目）と違い、利用者がオブジェクトの配列で直接指定する入力。
    // 項目の宣言先が parts のままだと組み立てが空振りする。
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('shorthand-list の入力は elements と awsFlag を持ち、parts を持たない', () => {
      for (const entry of allowlist) {
        const shorthandListInputs = entry.inputs.filter(candidate => candidate.kind === 'shorthand-list')
        for (const input of shorthandListInputs) {
          expect(input.parts, `${entry.toolName}.${input.name}`).toBeUndefined()
          expect(input.awsFlag, `${entry.toolName}.${input.name}`).toBeDefined()
          expect(input.elements ?? [], `${entry.toolName}.${input.name}`).not.toEqual([])
        }
      }
    })
  })

  it('exclusive に指定した入力名は、同じエントリに存在する', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリで、`exclusive` のグループに挙げた入力名が、同じエントリの入力に存在することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('exclusive のグループに挙げた入力名が同じエントリの入力に存在する', () => {
      for (const entry of allowlist) {
        const names = new Set(entry.inputs.map(input => input.name))
        const exclusiveGroups = entry.exclusive ?? []
        for (const group of exclusiveGroups) {
          for (const name of group) expect(names, `${entry.toolName} の exclusive`).toContain(name)
        }
      }
    })
  })

  it('JSON 出力を持たないツールは、高レベル s3 コマンドの aws_s3_ls だけになる', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。`jsonOutput` が偽のエントリが、`aws_s3_ls` だけであることを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    const withoutJson = whenStepSync('JSON 出力を持たないツールを集める', () =>
      allowlist.filter(entry => !entry.jsonOutput).map(entry => entry.toolName))

    thenStepSync('aws_s3_ls だけを返す', () => {
      expect(withoutJson).toEqual(['aws_s3_ls'])
    })
  })
})

describe('共通入力', () => {
  it('profile の入力は、英数字と _ . - を受け付け、それ以外の文字を拒否する', async () => {
    await explains('全ツールに共通の入力 `PROFILE_INPUT` のテストです。`dev-account.1` は受け付け、空白を含む `dev account` は拒否し、フラグが `--profile` で必須でないことを確認します。')
    const profileInput = givenStepSync('共通入力の profile の宣言がある', () => PROFILE_INPUT)
    const accepted = whenStepSync('正しい profile 名を検証する', () => profileInput.pattern?.test('dev-account.1'))
    const rejected = whenStepSync('空白を含む profile 名を検証する', () => profileInput.pattern?.test('dev account'))
    thenStepSync('正しい名前は受け付け、空白を含む名前は拒否し、フラグは --profile で必須にならない', () => {
      expect(accepted).toBe(true)
      expect(rejected).toBe(false)
      expect(profileInput.awsFlag).toBe('--profile')
      expect(profileInput.required).toBe(false)
    })
  })

  it('region の入力は、AWS のリージョン表記だけを受け付ける', async () => {
    await explains('全ツールに共通の入力 `REGION_INPUT` のテストです。`ap-northeast-1` や先頭が 4 文字の `eusc-de-east-1` は受け付け、`tokyo` のような不正な表記は拒否し、フラグが `--region` であることを確認します。')
    const regionInput = givenStepSync('共通入力の region の宣言がある', () => REGION_INPUT)
    const verdicts = whenStepSync('リージョン名を検証する', () => ({
      tokyo: regionInput.pattern?.test('ap-northeast-1'),
      gov: regionInput.pattern?.test('us-gov-west-1'),
      // European Sovereign Cloud は先頭が 4 文字。2 文字固定だと入力検証エラーで弾かれる。
      sovereign: regionInput.pattern?.test('eusc-de-east-1'),
      invalid: regionInput.pattern?.test('tokyo'),
      truncated: regionInput.pattern?.test('ap-northeast-'),
    }))
    thenStepSync('正しい表記は受け付け、不正な表記は拒否し、フラグは --region になる', () => {
      expect(verdicts).toEqual({ tokyo: true, gov: true, sovereign: true, invalid: false, truncated: false })
      expect(regionInput.awsFlag).toBe('--region')
    })
  })
})
