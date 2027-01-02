/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

import { InvalidValueError } from '../../../domain/errors.js'
import type { JsonValue } from '../../../domain/python-format.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../../tests/_helpers/temporary.js'
import { JSON_NULL } from '../../../domain/json-null.js'
import { OsError } from '../../os-error.js'
import {
  clearHostsConfigCache,
  ensureEnvironmentFile,
  getEnvironmentVariableName,
  getHostConfig,
  loadEnvironmentFile,
  loadHostsConfig,
  pythonString,
  ROOT_ENV_VAR_MAP,
  scopesFor,
  tokenUrlFor,
} from '../auth.js'

testFeature('WORKFLOW_CORE-ALL-INFORMATION_SECURITY')

useIsolatedEnvironment()

beforeEach(clearHostsConfigCache)
afterEach(clearHostsConfigCache)

const startingDirectory = process.cwd()
afterEach(() => {
  process.chdir(startingDirectory)
})

const ENTERPRISE_HOST = {
  env_var: 'PECOT_GITHUB_GHES_TOKEN',
  token_url: 'https://ghes.example.com/settings/tokens',
  description: 'GitHub Enterprise Server',
  scopes: ['repo', 'read:org', 'project'],
}

const PUBLIC_HOST = {
  env_var: 'PECOT_GITHUB_COM_TOKEN',
  token_url: 'https://github.com/settings/tokens',
  description: 'GitHub.com',
}

/**
一時のプロジェクトルートを作り、CLAUDE_PROJECT_DIR に向ける。hosts を渡すと設定ディレクトリの hosts.json に書く
*/
function useProject(hosts?: JsonValue): { readonly root: string, readonly config: string } {
  const root = makeTemporaryDirectory()
  const config = path.join(root, '.pecot', 'config')
  mkdirSync(config, { recursive: true })
  setEnvironment({ CLAUDE_PROJECT_DIR: root })
  if (hosts !== undefined) writeFileSync(path.join(config, 'hosts.json'), JSON.stringify({ hosts }))
  return { root, config }
}

describe('ホスト設定', () => {
  it('hosts.json が存在する場合は、ホスト設定を読み込む', async () => {
    await explains('ホスト設定を読み込む関数のテストです。`hosts.json` が存在する場合に、その内容をホスト設定として読み込むことを確認します。')
    givenStepSync('hosts.json を持つプロジェクトがある', () => {
      useProject({ 'github.com': PUBLIC_HOST })
    })
    const config = whenStepSync('ホスト設定を読み込む', () => loadHostsConfig())
    thenStepSync('hosts.json の内容をホスト設定として返す', () => {
      expect(config).toEqual({ hosts: { 'github.com': PUBLIC_HOST } })
    })
  })

  it('hosts.json が存在しない場合は、空の設定を返す', async () => {
    await explains('ホスト設定を読み込む関数のテストです。`hosts.json` が存在しない場合に、空のホスト設定（`{ hosts: {} }`）を返すことを確認します。')
    givenStepSync('hosts.json の無いプロジェクトがある', () => {
      useProject()
    })
    const config = whenStepSync('ホスト設定を読み込む', () => loadHostsConfig())
    thenStepSync('空のホスト設定を返す', () => {
      expect(config).toEqual({ hosts: {} })
    })
  })

  it('最上位がオブジェクトでない hosts.json は空の設定として扱う', async () => {
    await explains('ホスト設定を読み込む関数のテストです。最上位がオブジェクトでない `hosts.json`（`[1]`）の場合に、空の設定として扱い、ホストの設定が `undefined` になることを確認します。')
    givenStepSync('最上位が配列の hosts.json を持つプロジェクトがある', () => {
      const { config } = useProject()
      writeFileSync(path.join(config, 'hosts.json'), '[1]')
    })
    const results = whenStepSync('ホスト設定を読み込む', () => ({ config: loadHostsConfig(), host: getHostConfig('github.com') }))
    thenStepSync('空の設定を返し、ホストの設定は存在しない', () => {
      expect(results.config).toEqual({})
      expect(results.host).toBeUndefined()
    })
  })

  it('hosts.json が不正な JSON の場合は、InvalidValueError が発生する', async () => {
    await explains('ホスト設定を読み込む関数のテストです。`hosts.json` が不正な JSON の場合に、`InvalidValueError` が発生することを確認します。')
    givenStepSync('不正な hosts.json を持つプロジェクトがある', () => {
      const { config } = useProject()
      writeFileSync(path.join(config, 'hosts.json'), '{')
    })
    const outcome = whenStepSync('ホスト設定を読み込む', () => outcomeOf(() => loadHostsConfig()))
    thenStepSync('InvalidValueError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })

  it('ホスト設定はキャッシュされ、クリアすると読み直す', async () => {
    await explains('ホスト設定のキャッシュのテストです。`hosts.json` を削除しても同じ設定を返し、キャッシュをクリアすると読み直して空の設定になることを確認します。')
    const { config } = givenStepSync('hosts.json を持つプロジェクトがある', () => useProject({ 'github.com': { env_var: 'TEST_TOKEN' } }))
    const first = whenStepSync('ホスト設定を読み込む', () => loadHostsConfig())
    whenStepSync('hosts.json を削除する', () => {
      rmSync(path.join(config, 'hosts.json'))
    })
    const cached = whenStepSync('削除後にホスト設定を読み込む', () => loadHostsConfig())
    whenStepSync('キャッシュを破棄する', () => {
      clearHostsConfigCache()
    })
    const reloaded = whenStepSync('キャッシュを破棄した後にホスト設定を読み込む', () => loadHostsConfig())
    thenStepSync('削除後は同じ設定を返し、破棄した後は空の設定を返す', () => {
      expect(cached).toBe(first)
      expect(reloaded).toEqual({ hosts: {} })
    })
  })

  it('定義済みのホストを指定すると、そのホストの設定を返す', async () => {
    await explains('ホストの設定を取得する関数のテストです。定義済みのホストを指定した場合に、そのホストの設定を返すことを確認します。')
    givenStepSync('定義済みのホストを持つプロジェクトがある', () => {
      useProject({ 'ghes.example.com': { env_var: 'PECOT_GITHUB_GHES_TOKEN', token_url: 'https://ghes.example.com/settings/tokens' } })
    })
    const host = whenStepSync('ホストの設定を取得する', () => getHostConfig('ghes.example.com'))
    thenStepSync('そのホストの設定を返す', () => {
      expect(host).toEqual({ env_var: 'PECOT_GITHUB_GHES_TOKEN', token_url: 'https://ghes.example.com/settings/tokens' })
    })
  })

  it.each([
    ['未定義のホスト', { 'github.com': PUBLIC_HOST }, 'unknown.host.com'],
    ['値が空のオブジェクト', { 'github.com': {} }, 'github.com'],
    ['値がオブジェクトでない', { 'github.com': 'x' }, 'github.com'],
  ])('%s の場合は、undefined を返す', async (_name, hosts, host) => {
    await explains('ホストの設定を取得する関数のテストです。未定義のホストや、値が空のオブジェクト・オブジェクトでない定義の場合に、`undefined` を返すことを確認します。')
    givenStepSync(`${_name}を指定できるホストを持つプロジェクトがある`, () => {
      useProject(hosts)
    })
    const found = whenStepSync('ホストの設定を取得する', () => getHostConfig(host))
    thenStepSync('設定を返さない', () => {
      expect(found).toBeUndefined()
    })
  })

  it('hosts が配列の設定は、未定義として扱う', async () => {
    await explains('ホストの設定を取得する関数のテストです。`hosts` が配列（`[]`）の設定の場合に、ホストの設定を未定義として扱うことを確認します。')
    givenStepSync('hosts が配列の hosts.json を持つプロジェクトがある', () => {
      const { config } = useProject()
      writeFileSync(path.join(config, 'hosts.json'), '{"hosts": []}')
    })
    const found = whenStepSync('ホストの設定を取得する', () => getHostConfig('github.com'))
    thenStepSync('設定を返さない', () => {
      expect(found).toBeUndefined()
    })
  })

  it('環境変数名は hosts.json の env_var を使う', async () => {
    await explains('環境変数名を求める関数のテストです。`hosts.json` の `env_var` に書いた名前を、ホストごとに返すことを確認します。')
    givenStepSync('2 つのホストを持つプロジェクトがある', () => {
      useProject({
        'github.com': { env_var: 'PECOT_GITHUB_COM_TOKEN' },
        'ghes.example.com': { env_var: 'PECOT_GITHUB_GHES_TOKEN' },
      })
    })
    const names = whenStepSync('環境変数名を求める', () => [getEnvironmentVariableName('github.com'), getEnvironmentVariableName('ghes.example.com')])
    thenStepSync('ホストごとの env_var の名前を返す', () => {
      expect(names).toEqual(['PECOT_GITHUB_COM_TOKEN', 'PECOT_GITHUB_GHES_TOKEN'])
    })
  })

  it('未定義のホストの環境変数名は、ドットをアンダースコアに置き換えたフォールバックの名前にする', async () => {
    await explains('環境変数名を求める関数のテストです。未定義のホストの場合に、ドットをアンダースコアに置き換えたフォールバックの名前（`PECOT_GITHUB_GITLAB_EXAMPLE_COM_TOKEN`）を返すことを確認します。')
    givenStepSync('ホストを持たないプロジェクトがある', () => {
      useProject({})
    })
    const name = whenStepSync('環境変数名を求める', () => getEnvironmentVariableName('gitlab.example.com'))
    thenStepSync('ドットをアンダースコアに置き換えたフォールバックの名前を返す', () => {
      expect(name).toBe('PECOT_GITHUB_GITLAB_EXAMPLE_COM_TOKEN')
    })
  })

  it('hosts.json が存在しなくても、github.com は PECOT_GITHUB_COM_TOKEN を返す', async () => {
    await explains('環境変数名を求める関数のテストです。`hosts.json` が存在しなくても、`github.com` は `PECOT_GITHUB_COM_TOKEN` を返すことを確認します。')
    givenStepSync('hosts.json の無いプロジェクトがある', () => {
      useProject()
    })
    const name = whenStepSync('環境変数名を求める', () => getEnvironmentVariableName('github.com'))
    thenStepSync('PECOT_GITHUB_COM_TOKEN を返す', () => {
      expect(name).toBe('PECOT_GITHUB_COM_TOKEN')
    })
  })

  it('hosts.json の定義は既定の対応より優先する', async () => {
    await explains('環境変数名を求める関数のテストです。`hosts.json` の定義が、既定の対応より優先されることを確認します。')
    givenStepSync('env_var を上書きした hosts.json を持つプロジェクトがある', () => {
      useProject({ 'github.com': { env_var: 'MY_TOKEN' } })
    })
    const name = whenStepSync('環境変数名を求める', () => getEnvironmentVariableName('github.com'))
    thenStepSync('hosts.json の env_var の名前を返す', () => {
      expect(name).toBe('MY_TOKEN')
    })
  })

  it('プロジェクトルートが無ければ、既定の名前を返す', async () => {
    await explains('環境変数名を求める関数のテストです。checkout の前のように git リポジトリの外で実行した場合に、`hosts.json` を読まずに既定の名前を返すことを確認します。')
    givenStepSync('git リポジトリの外のディレクトリで実行している', () => {
      setEnvironment({ CLAUDE_PROJECT_DIR: undefined })
      process.chdir(makeTemporaryDirectory('pecot-nogit-'))
    })
    const name = whenStepSync('環境変数名を求める', () => getEnvironmentVariableName('github.com'))
    thenStepSync('既定の名前を返す', () => {
      expect(name).toBe('PECOT_GITHUB_COM_TOKEN')
    })
  })

  it('env_var を持たない定義は、KeyError と同じ文の InvalidValueError が発生する', async () => {
    await explains('環境変数名を求める関数のテストです。`env_var` を持たない定義の場合に、Python の `KeyError` と同じ文の `InvalidValueError` が発生することを確認します。')
    givenStepSync('env_var の無い定義を持つプロジェクトがある', () => {
      useProject({ 'github.com': { token_url: 'x' } })
    })
    const outcome = whenStepSync('環境変数名を求める', () => outcomeOf(() => getEnvironmentVariableName('github.com')))
    thenStepSync('KeyError と同じ文の InvalidValueError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new InvalidValueError('\'env_var\''))
    })
  })

  it('取得先 URL と scopes を返し、未定義のホストは設定画面の URL と空の scopes を返す', async () => {
    await explains('トークンの取得先 URL とスコープを求める関数のテストです。定義済みのホストはその値を返し、未定義のホストは設定画面の URL と空のスコープを返すことを確認します。')
    givenStepSync('スコープを持つホストを定義したプロジェクトがある', () => {
      useProject({ 'ghes.example.com': ENTERPRISE_HOST })
    })
    const values = whenStepSync('取得先 URL とスコープを求める', () => ({
      definedUrl: tokenUrlFor('ghes.example.com'),
      definedScopes: scopesFor('ghes.example.com'),
      undefinedUrl: tokenUrlFor('gitlab.example.com'),
      undefinedScopes: scopesFor('gitlab.example.com'),
    }))
    thenStepSync('定義済みのホストはその値を返し、未定義のホストは設定画面の URL と空のスコープを返す', () => {
      expect(values.definedUrl).toBe('https://ghes.example.com/settings/tokens')
      expect(values.definedScopes).toEqual(['repo', 'read:org', 'project'])
      expect(values.undefinedUrl).toBe('https://gitlab.example.com/settings/tokens')
      expect(values.undefinedScopes).toEqual([])
    })
  })

  it('scopes が配列でない場合は、空の配列を返す', async () => {
    await explains('トークンのスコープを求める関数のテストです。`scopes` が配列でない場合に、空のスコープを返すことを確認します。')
    givenStepSync('scopes が文字列のホストを持つプロジェクトがある', () => {
      useProject({ 'github.com': { ...PUBLIC_HOST, scopes: 'repo' } })
    })
    const scopes = whenStepSync('スコープを求める', () => scopesFor('github.com'))
    thenStepSync('空のスコープを返す', () => {
      expect(scopes).toEqual([])
    })
  })

  it('ルートの .env の変数名は、github.com の GITHUB_COM_TOKEN だけを持つ', async () => {
    await explains('ルートの `.env` の変数名のテストです。`ROOT_ENV_VAR_MAP` が、`github.com` に対する `GITHUB_COM_TOKEN` だけを持つことを確認します。')
    const map = givenStepSync('ルートの .env の変数名の対応がある', () => ROOT_ENV_VAR_MAP)
    const entries = whenStepSync('対応を一覧にする', () => [...map])
    thenStepSync('github.com の GITHUB_COM_TOKEN だけを持つ', () => {
      expect(entries).toEqual([['github.com', 'GITHUB_COM_TOKEN']])
    })
  })
})

describe('pythonString', () => {
  it('文字列はそのまま返し、それ以外は Python の repr と同じ形式にする', async () => {
    await explains('Python の文字列表現に変換する関数のテストです。文字列はそのまま返し、オブジェクトや数値は Python の `repr` と同じ形式の文字列にすることを確認します。')
    const values = givenStepSync('文字列とオブジェクトと数値がある', () => ({ text: 'a\'b', object: { a: [true, JSON_NULL] }, count: 5 }))
    const results = whenStepSync('Python の文字列表現に変換する', () => [pythonString(values.text), pythonString(values.object), pythonString(values.count)])
    thenStepSync('文字列はそのまま、それ以外は Python の repr と同じ形式にする', () => {
      expect(results).toEqual(['a\'b', '{\'a\': [True, None]}', '5'])
    })
  })
})

function environmentFile(content: string): string {
  const file = path.join(makeTemporaryDirectory(), '.env')
  writeFileSync(file, content)
  return file
}

describe('loadEnvironmentFile', () => {
  beforeEach(() => {
    vi.stubEnv('TEST_KEY', undefined)
    vi.stubEnv('ANOTHER_KEY', undefined)
    vi.stubEnv('VALID_KEY', undefined)
    vi.stubEnv('SPACED_KEY', undefined)
    vi.stubEnv('NO_EQUALS_LINE', undefined)
    vi.stubEnv('EMPTY_VALUE', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('KEY=VALUE を process.env に設定する', async () => {
    await explains('環境変数ファイルを読み込む関数のテストです。`KEY=VALUE` の行が、`process.env` に設定されることを確認します。')
    const file = givenStepSync('KEY=VALUE の行を持つ環境変数ファイルがある', () => environmentFile('TEST_KEY=test_value\nANOTHER_KEY=another_value\n'))
    whenStepSync('環境変数ファイルを読み込む', () => {
      loadEnvironmentFile(file)
    })
    thenStepSync('行の値を環境変数に設定する', () => {
      expect(process.env['TEST_KEY']).toBe('test_value')
      expect(process.env['ANOTHER_KEY']).toBe('another_value')
    })
  })

  it('コメント行と空行は無視する', async () => {
    await explains('環境変数ファイルを読み込む関数のテストです。コメント行と空行を無視し、通常の行だけを設定することを確認します。')
    const file = givenStepSync('コメントと空行を含む環境変数ファイルがある', () => environmentFile('# This is a comment\n\n\nVALID_KEY=valid_value\n   # indented comment\n'))
    whenStepSync('環境変数ファイルを読み込む', () => {
      loadEnvironmentFile(file)
    })
    thenStepSync('通常の行だけを環境変数に設定する', () => {
      expect(process.env['VALID_KEY']).toBe('valid_value')
      expect(process.env['# This is a comment']).toBeUndefined()
    })
  })

  it('既存の環境変数は上書きしない（空文字の値も既存として扱う）', async () => {
    await explains('環境変数ファイルを読み込む関数のテストです。すでに設定されている環境変数（空文字の値も含む）を、上書きしないことを確認します。')
    const file = givenStepSync('既存の環境変数と、同じ名前の行を持つ環境変数ファイルがある', () => {
      vi.stubEnv('EXISTING_KEY', 'original_value')
      vi.stubEnv('EMPTY_KEY', '')
      return environmentFile('EXISTING_KEY=new_value\nEMPTY_KEY=new_value\n')
    })
    whenStepSync('環境変数ファイルを読み込む', () => {
      loadEnvironmentFile(file)
    })
    thenStepSync('環境変数を変えない', () => {
      expect(process.env['EXISTING_KEY']).toBe('original_value')
      expect(process.env['EMPTY_KEY']).toBe('')
    })
  })

  it('ファイルが存在しない場合は、何もしない', async () => {
    await explains('環境変数ファイルを読み込む関数のテストです。ファイルが存在しない場合に、例外が発生せずに何もしないことを確認します。')
    const missing = givenStepSync('存在しない環境変数ファイルのパスがある', () => path.join(makeTemporaryDirectory(), 'nonexistent.env'))
    const outcome = whenStepSync('環境変数ファイルを読み込む', () => outcomeOf(() => {
      loadEnvironmentFile(missing)
    }))
    thenStepSync('例外を発生させない', () => {
      expect(() => {
        replay(outcome)
      }).not.toThrow()
    })
  })

  it('キーと値の前後の空白を取り除き、値の中の = と引用符はそのまま残す', async () => {
    await explains('環境変数ファイルを読み込む関数のテストです。キーと値の前後の空白を取り除き、値の中の `=` と引用符は保持することを確認します。')
    const file = givenStepSync('空白と = を含む環境変数ファイルがある', () => environmentFile('  SPACED_KEY  =  a=b "c"  \r\nNO_EQUALS_LINE\n=novalue\nEMPTY_VALUE=\n'))
    whenStepSync('環境変数ファイルを読み込む', () => {
      loadEnvironmentFile(file)
    })
    thenStepSync('前後の空白を取り除き、値の中の = と引用符を残して設定する', () => {
      expect(process.env['SPACED_KEY']).toBe('a=b "c"')
      expect(process.env['NO_EQUALS_LINE']).toBeUndefined()
      expect(process.env['EMPTY_VALUE']).toBe('')
      expect(Object.hasOwn(process.env, '')).toBe(false)
    })
  })

  it('読み取れない場合（ディレクトリ）は、Python の OSError と同じ文の OsError が発生する', async () => {
    await explains('環境変数ファイルを読み込む関数のテストです。読み取れない場合（ディレクトリを指定した場合）に、Python の `OSError` と同じ文の `OsError` が発生することを確認します。')
    const directory = givenStepSync('環境変数ファイルの代わりにディレクトリがある', () => makeTemporaryDirectory())
    const outcome = whenStepSync('ディレクトリを環境変数ファイルとして読み込む', () => outcomeOf(() => {
      loadEnvironmentFile(directory)
    }))
    thenStepSync('Python の OSError と同じ文の OsError を発生させる', () => {
      expect(() => {
        replay(outcome)
      }).toThrow(new OsError(`[Errno 21] Is a directory: '${directory}'`, 'EISDIR', directory))
    })
  })
})

function createdEnvironmentFile(host: string): string {
  const file = ensureEnvironmentFile(host)
  if (file === undefined) throw new Error('ensureEnvironmentFile did not create .env')
  return file
}

describe('ensureEnvironmentFile', () => {
  const HEADER = '# pecot-cli 認証設定\n# 各トークンの値を設定してください\n#\n# トークン作成時は必要なスコープを付与してください\n'

  // 期待結果は Python の ensure_env_file の出力
  it('スコープを持つホストでは、取得先とスコープを書いた .env を設定ディレクトリに新しく作成する', async () => {
    await explains('`.env` を用意する関数のテストです。スコープを持つホストの場合に、取得先とスコープを書いた `.env` を設定ディレクトリに新しく作成することを確認します。')
    const { config } = givenStepSync('スコープを持つホストを定義したプロジェクトがある', () => useProject({ 'ghes.example.com': ENTERPRISE_HOST }))
    const created = whenStepSync('.env を作成して読む', () => {
      const file = createdEnvironmentFile('ghes.example.com')
      return { file, content: readFileSync(file, 'utf8') }
    })
    thenStepSync('取得先とスコープを書いた .env を設定ディレクトリに作成する', () => {
      expect(created.file).toBe(path.join(config, '.env'))
      expect(created.content).toBe(
        `${HEADER}\n# GitHub Enterprise Server\n# 取得先: https://ghes.example.com/settings/tokens\n# 必要なスコープ: repo, read:org, project\nPECOT_GITHUB_GHES_TOKEN=\n`,
      )
    })
  })

  it('スコープを持たないホストの新規作成では、スコープの行が空行になる', async () => {
    await explains('`.env` を用意する関数のテストです。スコープを持たないホストの場合に、スコープの行が空行になり、`必要なスコープ:` を含まない `.env` を作成することを確認します。')
    givenStepSync('スコープを持たないホストを定義したプロジェクトがある', () => {
      useProject({ 'github.com': PUBLIC_HOST })
    })
    const content = whenStepSync('.env を作成して読む', () => readFileSync(createdEnvironmentFile('github.com'), 'utf8'))
    thenStepSync('スコープの行が空行で、必要なスコープを含まない .env を作成する', () => {
      expect(content).toBe(`${HEADER}\n# GitHub.com\n# 取得先: https://github.com/settings/tokens\n\nPECOT_GITHUB_COM_TOKEN=\n`)
      expect(content).not.toContain('必要なスコープ:')
    })
  })

  it('未定義のホストの新規作成では、フォールバックの環境変数名を使い、description にホスト名を書く', async () => {
    await explains('`.env` を用意する関数のテストです。未定義のホストの場合に、フォールバックの環境変数名を使い、説明にホスト名を書いた `.env` を作成することを確認します。')
    givenStepSync('ホストを持たないプロジェクトがある', () => {
      useProject({})
    })
    const content = whenStepSync('.env を作成して読む', () => readFileSync(createdEnvironmentFile('gitlab.example.com'), 'utf8'))
    thenStepSync('フォールバックの環境変数名を使い、説明にホスト名を書いた .env を作成する', () => {
      expect(content).toBe(
        `${HEADER}\n# gitlab.example.com\n# 取得先: https://gitlab.example.com/settings/tokens\n\nPECOT_GITHUB_GITLAB_EXAMPLE_COM_TOKEN=\n`,
      )
    })
  })

  it('既存の .env には追記し、既存の内容を保つ。2 回目は追記しない', async () => {
    await explains('`.env` を用意する関数のテストです。既存の `.env` がある場合に、既存の内容を保ったまま追記し、2 回目の呼び出しでは追記しないことを確認します。')
    const { config } = givenStepSync('ホストを持つプロジェクトがある', () => useProject({ 'github.com': PUBLIC_HOST }))
    const file = givenStepSync('既存の内容を持つ .env がある', () => {
      const existing = path.join(config, '.env')
      writeFileSync(existing, 'EXISTING_VAR=value\n')
      return existing
    })
    whenStepSync('.env を用意する', () => {
      ensureEnvironmentFile('github.com')
    })
    const first = whenStepSync('追記した .env を読む', () => readFileSync(file, 'utf8'))
    whenStepSync('もう一度 .env を用意する', () => {
      ensureEnvironmentFile('github.com')
    })
    const second = whenStepSync('もう一度 .env を読む', () => readFileSync(file, 'utf8'))
    thenStepSync('1 回目は既存の内容に追記し、2 回目は追記しない', () => {
      const expected = 'EXISTING_VAR=value\n\n# GitHub.com\n# 取得先: https://github.com/settings/tokens\n\nPECOT_GITHUB_COM_TOKEN=\n'
      expect(first).toBe(expected)
      expect(second).toBe(expected)
    })
  })

  it('環境変数名が既に存在する場合は、追記しない', async () => {
    await explains('`.env` を用意する関数のテストです。環境変数名がすでに `.env` に存在する場合は、追記しないことを確認します。')
    const { config } = givenStepSync('ホストを持つプロジェクトがある', () => useProject({ 'github.com': PUBLIC_HOST }))
    const file = givenStepSync('環境変数名を含む .env がある', () => {
      const existing = path.join(config, '.env')
      writeFileSync(existing, 'PECOT_GITHUB_COM_TOKEN=existing_token\n')
      return existing
    })
    whenStepSync('.env を用意する', () => {
      ensureEnvironmentFile('github.com')
    })
    const content = whenStepSync('.env を読む', () => readFileSync(file, 'utf8'))
    thenStepSync('.env に追記しない', () => {
      expect(content).toBe('PECOT_GITHUB_COM_TOKEN=existing_token\n')
    })
  })

  it('設定ディレクトリが存在しない場合は、何も作成せずに undefined を返す', async () => {
    await explains('`.env` を用意する関数のテストです。設定ディレクトリが存在しない場合に、何も作成せずに `undefined` を返すことを確認します。')
    const root = givenStepSync('設定ディレクトリの無いプロジェクトがある', () => {
      const created = makeTemporaryDirectory()
      setEnvironment({ CLAUDE_PROJECT_DIR: created })
      return created
    })
    const result = whenStepSync('.env を用意する', () => ({ file: ensureEnvironmentFile('github.com'), created: existsSync(path.join(root, '.pecot')) }))
    thenStepSync('何も作成せずに undefined を返す', () => {
      expect(result.file).toBeUndefined()
      expect(result.created).toBe(false)
    })
  })
})
