/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { outcomeOf, replay } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { ProjectRootNotFoundError } from '@pecot/workflow-core/domain/errors.js'
import { createIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { createRepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import {
  ensureWorkDirectory,
  hasFlag,
  getStateDirectory,
  readBaseRecord,
  readFlag,
  removeFlag,
  touchFlag,
  writeBaseRecord,
  writeFlag,
  writeSessionTitle,
} from '../state-store.js'

testFeature('PW-MCP-SESSION_START')

useIsolatedEnvironment()

function useProject(): string {
  const root = makeTemporaryDirectory()
  setEnvironment({ CLAUDE_PROJECT_DIR: root })
  return root
}

describe('getStateDirectory', () => {
  it('プロジェクトルートの下の .pecot/state のパスを返す', async () => {
    await explains('状態の保存先を求める `getStateDirectory` のテストです。環境変数 `CLAUDE_PROJECT_DIR` を指定した場合に、その下の `.pecot/state` のパスを返すことを確認します。')
    const root = givenStepSync('CLAUDE_PROJECT_DIR を指定したプロジェクトがある', () => useProject())
    const directory = whenStepSync('保存先を求める', () => getStateDirectory())
    thenStepSync('パスがプロジェクトルートの下の .pecot/state になっている', () => {
      expect(directory).toBe(path.join(root, '.pecot', 'state'))
    })
  })

  it('create を指定した場合は、ディレクトリが存在しなければ作成する', async () => {
    await explains('状態の保存先を求める `getStateDirectory` のテストです。`create: true` を指定した場合に、`.pecot/state` が存在しなくても作成してそのパスを返すことを確認します。')
    const stateDirectory = givenStepSync('.pecot/state が存在しないプロジェクトがある', () => path.join(useProject(), '.pecot', 'state'))
    const wasPresentBefore = whenStepSync('作成前にディレクトリの有無を調べる', () => existsSync(stateDirectory))
    const result = whenStepSync('create を指定して保存先を求める', () => getStateDirectory({ create: true }))
    thenStepSync('ディレクトリが作成され、そのパスが返る', () => {
      expect(wasPresentBefore).toBe(false)
      expect(result).toBe(stateDirectory)
      expect(existsSync(stateDirectory)).toBe(true)
    })
  })

  it('create を指定しない場合は、ディレクトリを作成しない', async () => {
    await explains('状態の保存先を求める `getStateDirectory` のテストです。`create` を指定しない場合に、`.pecot` ディレクトリを作成しないことを確認します。')
    const root = givenStepSync('.pecot が存在しないプロジェクトがある', () => useProject())
    whenStepSync('create を指定せず保存先を求める', () => getStateDirectory())
    thenStepSync('.pecot が作成されない', () => {
      expect(existsSync(path.join(root, '.pecot'))).toBe(false)
    })
  })
})

describe('touchFlag', () => {
  it('フラグファイルを作成する', async () => {
    await explains('フラグファイルを作成する `touchFlag` のテストです。`.pecot/state` が存在する場合に、`.test-flag` のファイルを作成することを確認します。')
    const root = givenStepSync('.pecot/state が存在するプロジェクトがある', () => {
      const created = useProject()
      mkdirSync(path.join(created, '.pecot', 'state'), { recursive: true })
      return created
    })
    whenStepSync('フラグファイルを作成する', () => {
      touchFlag('.test-flag')
    })
    thenStepSync('フラグファイルが存在する', () => {
      expect(existsSync(path.join(root, '.pecot', 'state', '.test-flag'))).toBe(true)
    })
  })

  it('状態のディレクトリが存在しない場合は、ディレクトリも作成してフラグファイルを作成する', async () => {
    await explains('フラグファイルを作成する `touchFlag` のテストです。`.pecot/state` が存在しない場合でも、ディレクトリを作成して `.test-flag` のファイルを作成することを確認します。')
    const root = givenStepSync('.pecot/state が存在しないプロジェクトがある', () => useProject())
    whenStepSync('フラグファイルを作成する', () => {
      touchFlag('.test-flag')
    })
    thenStepSync('フラグファイルが存在する', () => {
      expect(existsSync(path.join(root, '.pecot', 'state', '.test-flag'))).toBe(true)
    })
  })
})

describe('removeFlag', () => {
  it('フラグファイルを削除する', async () => {
    await explains('フラグファイルを削除する `removeFlag` のテストです。作成済みの `.test-flag` を削除した場合に、ファイルが存在しなくなることを確認します。')
    const root = givenStepSync('作成済みのフラグファイルがある', () => {
      const created = useProject()
      touchFlag('.test-flag')
      return created
    })
    whenStepSync('フラグファイルを削除する', () => {
      removeFlag('.test-flag')
    })
    thenStepSync('フラグファイルが存在しない', () => {
      expect(existsSync(path.join(root, '.pecot', 'state', '.test-flag'))).toBe(false)
    })
  })

  it('存在しないフラグファイルを指定しても、例外が発生しない', async () => {
    await explains('フラグファイルを削除する `removeFlag` のテストです。存在しない `.nonexistent-flag` を指定した場合でも、例外が発生しないことを確認します。')
    givenStepSync('.pecot/state だけを持ち、フラグファイルを持たないプロジェクトがある', () => {
      mkdirSync(path.join(useProject(), '.pecot', 'state'), { recursive: true })
    })
    const error = whenStepSync('存在しないフラグファイルを削除する', () => {
      try {
        removeFlag('.nonexistent-flag')
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('例外が発生しない', () => {
      expect(error).toBeUndefined()
    })
  })
})

describe('hasFlag', () => {
  it('フラグファイルが存在する場合は、true を返す', async () => {
    await explains('フラグファイルの有無を判定する `hasFlag` のテストです。`.test-flag` のファイルが存在する場合に、`true` を返すことを確認します。')
    givenStepSync('フラグファイルの存在するプロジェクトがある', () => {
      const root = useProject()
      mkdirSync(path.join(root, '.pecot', 'state'), { recursive: true })
      writeFileSync(path.join(root, '.pecot', 'state', '.test-flag'), '')
    })
    const isSet = whenStepSync('フラグの有無を調べる', () => hasFlag('.test-flag'))
    thenStepSync('結果が true になっている', () => {
      expect(isSet).toBe(true)
    })
  })

  it('フラグファイルが存在しない場合は、false を返す', async () => {
    await explains('フラグファイルの有無を判定する `hasFlag` のテストです。`.nonexistent-flag` が存在しない場合に、`false` を返すことを確認します。')
    givenStepSync('.pecot/state だけを持ち、フラグファイルを持たないプロジェクトがある', () => {
      mkdirSync(path.join(useProject(), '.pecot', 'state'), { recursive: true })
    })
    const isSet = whenStepSync('存在しないフラグの有無を調べる', () => hasFlag('.nonexistent-flag'))
    thenStepSync('結果が false になっている', () => {
      expect(isSet).toBe(false)
    })
  })

  it('状態のディレクトリが存在しない場合でも、false を返す', async () => {
    await explains('フラグファイルの有無を判定する `hasFlag` のテストです。`.pecot/state` が存在しない場合でも、例外が発生せずに `false` を返すことを確認します。')
    givenStepSync('.pecot/state が存在しないプロジェクトがある', () => useProject())
    const isSet = whenStepSync('フラグの有無を調べる', () => hasFlag('.test-flag'))
    thenStepSync('結果が false になっている', () => {
      expect(isSet).toBe(false)
    })
  })

  it('ディレクトリは通常のファイルではないため、false を返す', async () => {
    await explains('フラグファイルの有無を判定する `hasFlag` のテストです。同じ名前のディレクトリが存在する場合に、通常のファイルではないため `false` を返すことを確認します。')
    givenStepSync('フラグと同じ名前のディレクトリを置いたプロジェクトがある', () => {
      mkdirSync(path.join(useProject(), '.pecot', 'state', '.dir-flag'), { recursive: true })
    })
    const isSet = whenStepSync('フラグの有無を調べる', () => hasFlag('.dir-flag'))
    thenStepSync('結果が false になっている', () => {
      expect(isSet).toBe(false)
    })
  })
})

describe('readFlag（存在の確認と読み取りの間に消えた場合）', () => {
  it('フラグの名前がディレクトリの場合は、undefined を返す', async () => {
    await explains('フラグファイルを読み込む `readFlag` のテストです。存在の確認から読み込みまでの間に状態が変わり、名前がディレクトリになっていた場合に、`undefined` を返すことを確認します。')
    givenStepSync('フラグと同じ名前のディレクトリを置いたプロジェクトがある', () => {
      mkdirSync(path.join(useProject(), '.pecot', 'state', '.dir-flag'), { recursive: true })
    })
    const result = whenStepSync('フラグを読む', () => readFlag('.dir-flag'))
    thenStepSync('結果が undefined になっている', () => {
      expect(result).toBeUndefined()
    })
  })

  it('リンク先が存在しないシンボリックリンクの場合は、undefined を返す', async () => {
    await explains('フラグファイルを読み込む `readFlag` のテストです。リンク先が存在しないシンボリックリンクを指定した場合に、ファイルが存在しないものとして `undefined` を返すことを確認します。')
    givenStepSync('リンク先の無いシンボリックリンクをフラグに置いたプロジェクトがある', () => {
      const root = useProject()
      mkdirSync(path.join(root, '.pecot', 'state'), { recursive: true })
      symlinkSync(path.join(root, 'nowhere'), path.join(root, '.pecot', 'state', '.dangling'))
    })
    const result = whenStepSync('フラグを読む', () => readFlag('.dangling'))
    thenStepSync('結果が undefined になっている', () => {
      expect(result).toBeUndefined()
    })
  })
})

describe('writeFlag / readFlag', () => {
  it('フラグに内容を書き込み、読み込むときは前後の空白を取り除く', async () => {
    await explains('フラグファイルを書き込む `writeFlag` と、読み込む `readFlag` のテストです。前後に空白と改行がある `  #1 題名 ` を書き込んだ場合に、空白を取り除いた `#1 題名` を返すことを確認します。')
    const content = givenStepSync('プロジェクトと、前後に空白と改行を含む内容がある', () => {
      useProject()
      return '  #1 題名 \n'
    })
    const result = whenStepSync('内容を書き込み、フラグを読む', () => {
      writeFlag('.pecot-session-title', content)
      return readFlag('.pecot-session-title')
    })
    thenStepSync('空白を取り除いた #1 題名 が返る', () => {
      expect(result).toBe('#1 題名')
    })
  })

  it('フラグファイルが存在しない場合は、undefined を返す', async () => {
    await explains('フラグファイルを読み込む `readFlag` のテストです。`.missing` のファイルが存在しない場合に、`undefined` を返すことを確認します。')
    givenStepSync('フラグファイルの存在しないプロジェクトがある', () => useProject())
    const result = whenStepSync('存在しないフラグを読む', () => readFlag('.missing'))
    thenStepSync('結果が undefined になっている', () => {
      expect(result).toBeUndefined()
    })
  })

  it('読み込むときは、改行を LF に統一する', async () => {
    await explains('フラグファイルを読み込む `readFlag` のテストです。改行が CRLF のファイルを読み込んだ場合に、改行を LF に統一した `a` と `b` の 2 行を返すことを確認します。')
    givenStepSync('CRLF の改行のフラグファイルを置いたプロジェクトがある', () => {
      const root = useProject()
      mkdirSync(path.join(root, '.pecot', 'state'), { recursive: true })
      writeFileSync(path.join(root, '.pecot', 'state', '.crlf'), 'a\r\nb\r\n')
    })
    const result = whenStepSync('フラグを読む', () => readFlag('.crlf'))
    thenStepSync('改行が LF に統一された a と b の 2 行が返る', () => {
      expect(result).toBe('a\nb')
    })
  })
})

describe('ensureWorkDirectory', () => {
  it('Issue の番号の作業ディレクトリ .pecot/work/N を作成して返す', async () => {
    await explains('作業ディレクトリを作成する `ensureWorkDirectory` のテストです。番号 `655` を指定した場合に、`.pecot/work/655` を作成してそのパスを返すことを確認します。')
    const root = givenStepSync('プロジェクトがある', () => useProject())
    const result = whenStepSync('番号 655 の作業ディレクトリを作成する', () => ensureWorkDirectory(655))
    thenStepSync('.pecot/work/655 が作成され、そのパスが返る', () => {
      expect(result).toBe(path.join(root, '.pecot', 'work', '655'))
      expect(existsSync(result)).toBe(true)
    })
  })

  it('作業ディレクトリが既に存在する場合は、中のファイルを残してパスを返す', async () => {
    await explains('作業ディレクトリを作成する `ensureWorkDirectory` のテストです。ファイルのある `.pecot/work/655` が既に存在する場合に、例外が発生せず、ファイルを残してそのパスを返すことを確認します。')
    const file = givenStepSync('ファイルのある .pecot/work/655 を持つプロジェクトがある', () => {
      const directory = path.join(useProject(), '.pecot', 'work', '655')
      mkdirSync(directory, { recursive: true })
      writeFileSync(path.join(directory, 'keep'), 'x')
      return path.join(directory, 'keep')
    })
    const result = whenStepSync('作業ディレクトリを作成する', () => ensureWorkDirectory(655))
    thenStepSync('ファイルが残り、そのパスが返る', () => {
      expect(result).toBe(path.dirname(file))
      expect(readFileSync(file, 'utf8')).toBe('x')
    })
  })

  it('作業ディレクトリを作成できない場合（work がファイルの場合）は、原因の例外を送出する', async () => {
    await explains('作業ディレクトリを作成する `ensureWorkDirectory` のテストです。`.pecot/work` がファイルとして存在し、ディレクトリを作成できない場合に、作成できないパスを持つ例外を送出することを確認します。')
    const root = givenStepSync('.pecot/work がファイルとして存在するプロジェクトがある', () => {
      const created = useProject()
      mkdirSync(path.join(created, '.pecot'), { recursive: true })
      writeFileSync(path.join(created, '.pecot', 'work'), 'file')
      return created
    })
    const outcome = whenStepSync('作業ディレクトリを作成する', () => outcomeOf(() => ensureWorkDirectory(1)))
    thenStepSync('作成できないパスを持つ例外が送出される', () => {
      expect(() => replay(outcome)).toThrow(path.join(root, '.pecot', 'work', '1'))
    })
  })

  it('プロジェクトルートを特定できない場合は、ProjectRootNotFoundError を送出する', async () => {
    await explains('作業ディレクトリを作成する `ensureWorkDirectory` のテストです。プロジェクトルートを特定できないディレクトリで実行した場合に、`ProjectRootNotFoundError` を送出することを確認します。')
    const outside = givenStepSync('プロジェクトルートを特定できないディレクトリがある', () => makeTemporaryDirectory())
    const previous = process.cwd()
    const outcome = whenStepSync('そのディレクトリで作業ディレクトリを作成する', () => {
      process.chdir(outside)
      try {
        return outcomeOf(() => ensureWorkDirectory(655))
      }
      finally {
        process.chdir(previous)
      }
    })
    thenStepSync('ProjectRootNotFoundError が送出される', () => {
      expect(() => replay(outcome)).toThrow(ProjectRootNotFoundError)
    })
  })
})

describe('writeSessionTitle', () => {
  it('作業の Issue の番号を、.pecot-session-title だけに書き込む', async () => {
    await explains('作業の Issue の番号を書き込む `writeSessionTitle` のテストです。番号 `1253` を指定した場合に、`.pecot/state` の中は `.pecot-session-title` だけが作成され、内容が `#1253` になることを確認します。')
    const stateDirectory = givenStepSync('プロジェクトがある', () => path.join(useProject(), '.pecot', 'state'))
    whenStepSync('番号を書き込む', () => {
      writeSessionTitle(1253)
    })
    thenStepSync('.pecot-session-title だけが作成され、内容が #1253 になっている', () => {
      expect(readdirSync(stateDirectory)).toEqual(['.pecot-session-title'])
      expect(readFileSync(path.join(stateDirectory, '.pecot-session-title'), 'utf8')).toBe('#1253')
    })
  })
})

describe('writeBaseRecord / readBaseRecord', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567'

  it('スタックした base の記録を書き込み、読み込んで同じ内容を取得する', async () => {
    await explains('base の記録を書き込む `writeBaseRecord` と、読み込む `readBaseRecord` のテストです。ブランチ・SHA・親の Issue を書き込んだ場合に、`.pecot-base` が `feat/3 <SHA> acme/demo#3` の形になり、`stacked` として読み込めることを確認します。')
    const root = givenStepSync('プロジェクトがある', () => useProject())
    whenStepSync('base の記録を書き込む', () => {
      writeBaseRecord({ branch: 'feat/3', sha: SHA, stackedOn: createIssueReference(createRepositoryReference('acme', 'demo'), 3) })
    })
    const record = whenStepSync('base の記録を読む', () => readBaseRecord())
    thenStepSync('ファイルの内容が feat/3 <SHA> acme/demo#3 で、stacked として読める', () => {
      expect(readFileSync(path.join(root, '.pecot', 'state', '.pecot-base'), 'utf8')).toBe(`feat/3 ${SHA} acme/demo#3`)
      expect(record).toMatchObject({ kind: 'stacked', record: { branch: 'feat/3', sha: SHA }, stackedOn: { number: 3 } })
    })
  })

  it('記録のファイルが存在しない場合は、開発ブランチから着手したものとして読み込む', async () => {
    await explains('base の記録を読み込む `readBaseRecord` のテストです。`.pecot-base` が存在しない場合に、`kind` が `development` で `record` が `undefined` の結果を返すことを確認します。')
    givenStepSync('.pecot-base が存在しないプロジェクトがある', () => useProject())
    const record = whenStepSync('base の記録を読む', () => readBaseRecord())
    thenStepSync('kind が development で、record が undefined になっている', () => {
      expect(record).toEqual({ kind: 'development', record: undefined })
    })
  })

  it('記録の形式が不正な場合は、malformed として読み込む', async () => {
    await explains('base の記録を読み込む `readBaseRecord` のテストです。`.pecot-base` の内容が `garbage` のように不正な場合に、`kind` が `malformed` で内容を含む結果を返すことを確認します。')
    givenStepSync('不正な内容の .pecot-base を置いたプロジェクトがある', () => {
      useProject()
      writeFlag('.pecot-base', 'garbage')
    })
    const record = whenStepSync('base の記録を読む', () => readBaseRecord())
    thenStepSync('kind が malformed で、内容を含む', () => {
      expect(record).toEqual({ kind: 'malformed', content: 'garbage' })
    })
  })
})
