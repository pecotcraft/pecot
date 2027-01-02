/**
@module-tag component
*/
// domain/slidev-project/lint.ts の unit test。eslint は fake EslintRunner に差し替える。
// 実 eslint 起動は integration/commands/slide-lint.test.ts が見る。

import { describe, expect, it } from 'vitest'

import type { SpawnResult } from '../../../src/domain/_shared/spawn-result.js'
import type { DeckLintInput } from '../../../src/domain/slidev-theme/deck-lint-input.js'
import type {
  EslintRunArguments,
  SlideLintDependencies,
  SlideLintFsAdapter,
} from '../../../src/domain/slidev-project/lint.js'
import { ProjectDirectoryError } from '../../../src/domain/slidev-project/project-directory.js'
import {
  SlideLintRuntimeError,
  runSlideLint,
  toRelativePath,
} from '../../../src/domain/slidev-project/lint.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_LINT')

const PROJECT_DIR = '/tmp/talk'
const ASSETS_DIR = '/plugin/assets/slidev'
const DECK_LINT_CONFIG = '/plugin/assets/slidev/deck-lint.env.config.js'
const LINT: DeckLintInput = {
  referencesDirectories: ['/tmp/talk/references', '/theme/references'],
  panels: {},
  markerLayouts: [],
  rules: { 'slidev-pages-lint/no-missing-page': 'error' },
}

function spawnResult(overrides: Readonly<Partial<SpawnResult>>): SpawnResult {
  return {
    exitCode: 0,
    // eslint-disable-next-line unicorn/no-null -- SpawnResult の signal は null が既定
    signal: null,
    stdout: '[]',
    stderr: '',
    timedOut: false,
    ...overrides,
  }
}

function fakeFs(overrides: Readonly<Partial<SlideLintFsAdapter>> = {}): SlideLintFsAdapter {
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- fake adapter は同期実装で十分
    projectDirectoryExists: async () => ({ exists: true, isDirectory: true }),
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    doesSlidesMdExist: async () => true,
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    listSkippedSymlinkPageDirectories: async () => [],
    ...overrides,
  }
}

function dependencies(
  result: Readonly<SpawnResult>,
  fs: Readonly<SlideLintFsAdapter> = fakeFs(),
): SlideLintDependencies {
  return {
    assetsDirectory: ASSETS_DIR,
    deckLintConfig: DECK_LINT_CONFIG,
    // eslint-disable-next-line @typescript-eslint/require-await -- fake port は同期実装で十分
    readLint: async () => LINT,
    fs,
    // eslint-disable-next-line @typescript-eslint/require-await -- fake port は同期実装で十分
    eslint: { run: async () => result },
  }
}

describe('runSlideLint 集計', () => {
  it('違反がなければ、outcome を clean にして、lint した件数を返す', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の結果が、2 つのファイルでどちらもエラーと警告が 0 件の場合に、`outcome` が `clean` になり、`lintedFileCount` が 2、違反の一覧が空になることを確認します。')
    const stdout = givenStepSync('eslint の結果として、2 つのファイルのどちらもエラー 0 件・警告 0 件の JSON がある', () => JSON.stringify([
      { filePath: `${PROJECT_DIR}/pages/cover.md`, errorCount: 0, warningCount: 0, messages: [] },
      { filePath: `${PROJECT_DIR}/slides.md`, errorCount: 0, warningCount: 0, messages: [] },
    ]))
    const summary = await whenStep('lint を集計する', async () => await runSlideLint({ directory: PROJECT_DIR }, dependencies(spawnResult({ stdout }))))

    thenStepSync('outcome が clean で、lint した件数が 2 で、違反の一覧が空になる', () => {
      expect(summary.outcome).toBe('clean')
      expect(summary.lintedFileCount).toBe(2)
      expect(summary.errorCount).toBe(0)
      expect(summary.violations).toStrictEqual([])
    })
  })

  it('違反があれば、outcome を violations にして、Slidev のプロジェクトからの相対パスで違反の一覧を返す', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の結果にエラーと警告がある場合に、`outcome` が `violations` になり、違反が相対パスで返ることを確認します。')
    const stdout = givenStepSync('eslint の結果に、エラー 2 件と警告 1 件があり、ruleId の無いメッセージも含まれる', () => JSON.stringify([
      {
        filePath: `${PROJECT_DIR}/pages/01-intro.md`,
        errorCount: 2,
        warningCount: 1,
        messages: [
          {
            ruleId: 'slidev-pages-lint/no-numeric-filename-prefix',
            message: '数字プレフィックス禁止',
            line: 1,
            column: 0,
          },
          // eslint は parse error 等で ruleId: null を返すため、null 自体が検証対象の実データ。
          // eslint-disable-next-line unicorn/no-null -- eslint の JSON 出力を再現する
          { ruleId: null },
        ],
      },
    ]))
    const summary = await whenStep('lint を集計する', async () => await runSlideLint({ directory: PROJECT_DIR }, dependencies(spawnResult({ exitCode: 1, stdout }))))

    thenStepSync('outcome が violations になり、件数と、相対パスの違反の一覧を返す', () => {
      expect(summary.outcome).toBe('violations')
      expect(summary.errorCount).toBe(2)
      expect(summary.warningCount).toBe(1)
      expect(summary.violations).toStrictEqual([
        {
          file: 'pages/01-intro.md',
          line: 1,
          column: 0,
          rule: 'slidev-pages-lint/no-numeric-filename-prefix',
          message: '数字プレフィックス禁止',
        },
        { file: 'pages/01-intro.md', line: 0, column: 0, rule: '(unknown rule)', message: '' },
      ])
    })
  })

  it('eslint の結果に件数の項目がなければ、0 件で違反なしとして扱う', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の結果が `[{}]` のように件数の項目を持たない場合に、`lintedFileCount` が 1、エラーと警告が 0 件、`outcome` が `clean` になることを確認します。')
    const stdout = givenStepSync('eslint の結果として、件数の項目を持たない [{}] がある', () => '[{}]')
    const summary = await whenStep('lint を集計する', async () => await runSlideLint({ directory: PROJECT_DIR }, dependencies(spawnResult({ stdout }))))

    thenStepSync('lint した件数が 1、エラーと警告が 0 件で、outcome が clean になる', () => {
      expect(summary.lintedFileCount).toBe(1)
      expect(summary.errorCount).toBe(0)
      expect(summary.warningCount).toBe(0)
      expect(summary.outcome).toBe('clean')
    })
  })

  it('lint の対象のファイルが 0 件なら、違反が 0 件の場合と区別して、outcome を no-target にする', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の結果が空の配列の場合に、`outcome` が `no-target` になり、`lintedFileCount` とエラーの件数が 0 になることを確認します。')
    const stdout = givenStepSync('eslint の結果として空の配列がある', () => '[]')
    const summary = await whenStep('lint を集計する', async () => await runSlideLint({ directory: PROJECT_DIR }, dependencies(spawnResult({ stdout }))))

    thenStepSync('outcome が no-target で、lint した件数とエラーの件数が 0 になる', () => {
      expect(summary.outcome).toBe('no-target')
      expect(summary.lintedFileCount).toBe(0)
      expect(summary.errorCount).toBe(0)
    })
  })

  it('シンボリックリンクのディレクトリを見つけた場合は、結果に載せるが、outcome は変えない', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。シンボリックリンクの `pages/sub` がある場合に、結果の `skippedSymlinkDirectories` に載せることを確認します。')
    const { fs, stdout } = givenStepSync('違反の無い eslint の結果と、シンボリックリンクの pages/sub がある', () => ({
      fs: fakeFs({
        // eslint-disable-next-line @typescript-eslint/require-await -- fake adapter は同期実装で十分
        listSkippedSymlinkPageDirectories: async () => ['pages/sub'],
      }),
      stdout: JSON.stringify([
        { filePath: `${PROJECT_DIR}/slides.md`, errorCount: 0, warningCount: 0, messages: [] },
      ]),
    }))
    const summary = await whenStep('lint を集計する', async () => await runSlideLint({ directory: PROJECT_DIR }, dependencies(spawnResult({ stdout }), fs)))

    thenStepSync('結果の skippedSymlinkDirectories に載り、outcome は clean のままになる', () => {
      expect(summary.skippedSymlinkDirectories).toStrictEqual(['pages/sub'])
      expect(summary.outcome).toBe('clean')
    })
  })

  it('lint の対象のファイルが 0 件でも、見つけたシンボリックリンクのディレクトリを結果に載せる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の結果が空で `pages/sub` のシンボリックリンクがある場合に、`outcome` が `no-target` になることを確認します。')
    const fs = givenStepSync('eslint の結果が空で、シンボリックリンクの pages/sub がある', () => fakeFs({
      // eslint-disable-next-line @typescript-eslint/require-await -- 同上
      listSkippedSymlinkPageDirectories: async () => ['pages/sub'],
    }))
    const summary = await whenStep('lint を集計する', async () => await runSlideLint({ directory: PROJECT_DIR }, dependencies(spawnResult({ stdout: '[]' }), fs)))

    thenStepSync('outcome が no-target になり、結果にディレクトリが載る', () => {
      expect(summary.outcome).toBe('no-target')
      expect(summary.skippedSymlinkDirectories).toStrictEqual(['pages/sub'])
    })
  })

  it('eslint の実行には、Slidev のプロジェクト・assets のディレクトリ・deck lint の設定・読み取った lint の設定を渡す', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の実行に渡す引数として、`projectDirectory`・`assetsDirectory`・`deckLintConfig`・`lint` を、指定した値で 1 回だけ渡すことを確認します。')
    const seen = givenStepSync('eslint に渡る引数を記録する依存がある', (): EslintRunArguments[] => [])
    await whenStep('lint を動かす', async () => {
      await runSlideLint({ directory: PROJECT_DIR }, {
        assetsDirectory: ASSETS_DIR,
        deckLintConfig: DECK_LINT_CONFIG,
        // eslint-disable-next-line @typescript-eslint/require-await -- fake port は同期実装で十分
        readLint: async () => LINT,
        fs: fakeFs(),
        eslint: {
          // eslint-disable-next-line @typescript-eslint/require-await -- fake port は同期実装で十分
          run: async (arguments_: Readonly<EslintRunArguments>) => {
            seen.push(arguments_)
            return spawnResult({})
          },
        },
      })
    })

    thenStepSync('Slidev のプロジェクト・assets のディレクトリ・deck lint の設定・読み取った lint の設定を、1 回だけ渡す', () => {
      expect(seen).toStrictEqual([
        { projectDirectory: PROJECT_DIR, assetsDirectory: ASSETS_DIR, deckLintConfig: DECK_LINT_CONFIG, lint: LINT },
      ])
    })
  })
})

describe('runSlideLint の eslint 実行失敗の分岐', () => {
  it('eslint が時間切れになった場合は、終了コードが null でも、時間切れの例外を発生させる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。`timedOut` が `true` で終了コードが `null` の場合に、`SlideLintRuntimeError` が発生し、対処の方法を案内することを確認します。')
    const result = givenStepSync('eslint が時間切れになり、終了コードが null、標準エラーが空の結果がある', () => {
      // eslint-disable-next-line unicorn/no-null -- SIGTERM 終了時の SpawnResult 契約
      return spawnResult({ exitCode: null, timedOut: true, stderr: '' })
    })
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies(result))))

    thenStepSync('時間切れの例外が発生し、メッセージは stderr の無い旨と対処の方法を含む', () => {
      expect(error).toBeInstanceOf(SlideLintRuntimeError)
      expect(error).toHaveProperty('message', expect.stringContaining('(no stderr)'))
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: close other heavy processes and call slide_lint again'))
    })
  })

  it('eslint を起動できなかった場合は、理由が eslint-not-launched の例外を発生させる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。終了コードが `null` で、標準エラーに `spawn ENOENT` がある場合に、理由が `eslint-not-launched` の例外が発生し、対処の方法を案内することを確認します。')
    const result = givenStepSync('eslint を起動できず、終了コードが null で、標準エラーに spawn ENOENT がある', () => {
      // eslint-disable-next-line unicorn/no-null -- 起動失敗時の SpawnResult 契約
      return spawnResult({ exitCode: null, stderr: 'spawn ENOENT' })
    })
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies(result))))

    thenStepSync('理由が eslint-not-launched の例外が発生し、メッセージに対処の方法が含まれる', () => {
      expect(error).toMatchObject({ reason: 'eslint-not-launched' })
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: call slide_lint again; if it still fails, reinstall the pecot-visual plugin'))
    })
  })

  it('eslint が終了コード 2 で終了した場合は、使い方の誤りと区別して、理由が eslint-failed の例外を発生させる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の終了コードが 2 で、標準出力が空の場合に、理由が `eslint-failed` の例外が発生し、対処の方法を案内することを確認します。')
    const result = givenStepSync('eslint が終了コード 2 を返し、標準出力が空の結果がある', () => spawnResult({ exitCode: 2, stdout: '', stderr: 'Oops! Something went wrong!' }))
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies(result))))

    thenStepSync('理由が eslint-failed の例外が発生し、メッセージに対処の方法が含まれる', () => {
      expect(error).toMatchObject({ reason: 'eslint-failed' })
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: correct the file named in the message'))
    })
  })

  it('標準エラーが長い場合は、一部を抜粋してメッセージに載せる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。標準エラーが 1000 文字の `x` の場合に、発生する例外のメッセージに省略を表す `...` が含まれることを確認します。')
    const result = givenStepSync('eslint の標準エラーが 1000 文字の x になっている', () => {
      // eslint-disable-next-line unicorn/no-null -- 起動失敗時の SpawnResult 契約
      return spawnResult({ exitCode: null, stderr: 'x'.repeat(1000) })
    })
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies(result))))

    thenStepSync('例外のメッセージに省略を表す ... が含まれる', () => {
      expect(error).toHaveProperty('message', expect.stringContaining('...'))
    })
  })

  it('標準出力が JSON として読み取れない場合は、理由が invalid-report の例外を発生させる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の標準出力が `not json` の場合に、理由が `invalid-report` の例外が発生し、対処の方法を案内することを確認します。')
    const result = givenStepSync('eslint の標準出力が JSON ではない not json になっている', () => spawnResult({ stdout: 'not json' }))
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies(result))))

    thenStepSync('理由が invalid-report の例外が発生し、メッセージに対処の方法が含まれる', () => {
      expect(error).toMatchObject({ reason: 'invalid-report' })
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: call slide_lint again; if it still fails, reinstall the pecot-visual plugin'))
    })
  })

  it('標準出力が配列ではない JSON の場合も、理由が invalid-report の例外を発生させる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。eslint の標準出力が `{"a":1}` のように配列ではない JSON の場合に、理由が `invalid-report` の例外が発生し、対処の方法を案内することを確認します。')
    const result = givenStepSync('eslint の標準出力が配列ではない JSON になっている', () => spawnResult({ stdout: '{"a":1}' }))
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies(result))))

    thenStepSync('理由が invalid-report の例外が発生し、メッセージに対処の方法が含まれる', () => {
      expect(error).toMatchObject({ reason: 'invalid-report' })
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: call slide_lint again; if it still fails, reinstall the pecot-visual plugin'))
    })
  })
})

describe('runSlideLint の Slidev のプロジェクトの検証', () => {
  it('Slidev のプロジェクトに相対パスを指定すると、使い方の誤りの例外が発生する', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。`directory` に `relative/talk` のような相対パスを渡した場合に、`ProjectDirectoryError` が発生することを確認します。')
    const dependencies_ = givenStepSync('相対パスの Slidev のプロジェクトが指定されている', () => dependencies(spawnResult({})))
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: 'relative/talk' }, dependencies_)))

    thenStepSync('使い方の誤りの例外が発生する', () => {
      expect(error).toBeInstanceOf(ProjectDirectoryError)
    })
  })

  it('Slidev のプロジェクトが存在しない場合は、理由が dir-not-found の例外を発生させる', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。指定したディレクトリが存在しない場合に、理由が `dir-not-found` の例外が発生し、対処の方法を案内することを確認します。')
    const dependencies_ = givenStepSync('指定したディレクトリが存在しない', () => {
      // eslint-disable-next-line @typescript-eslint/require-await -- fake adapter は同期実装で十分
      const fs = fakeFs({ projectDirectoryExists: async () => ({ exists: false, isDirectory: false }) })
      return dependencies(spawnResult({}), fs)
    })
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies_)))

    thenStepSync('理由が dir-not-found の例外が発生し、メッセージに対処の方法が含まれる', () => {
      expect(error).toMatchObject({ reason: 'dir-not-found' })
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: specify a directory created by slide_create'))
    })
  })

  it('Slidev のプロジェクトにディレクトリではないパスを指定すると、理由が not-a-directory の例外が発生する', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。指定したパスが存在するがディレクトリではない場合に、理由が `not-a-directory` の例外が発生し、対処の方法を案内することを確認します。')
    const dependencies_ = givenStepSync('指定したパスが存在するがディレクトリではない', () => {
      // eslint-disable-next-line @typescript-eslint/require-await -- 同上
      const fs = fakeFs({ projectDirectoryExists: async () => ({ exists: true, isDirectory: false }) })
      return dependencies(spawnResult({}), fs)
    })
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies_)))

    thenStepSync('理由が not-a-directory の例外が発生し、メッセージに対処の方法が含まれる', () => {
      expect(error).toMatchObject({ reason: 'not-a-directory' })
      expect(error).toHaveProperty('message', expect.stringContaining('(fix: specify a directory created by slide_create'))
    })
  })

  it('slides.md が存在しないディレクトリを指定すると、理由が not-slidev-project の例外が発生する', async () => {
    await explains('スライドを lint する `runSlideLint` のテストです。`slides.md` が存在しないディレクトリを指定した場合に、理由が `not-slidev-project` の例外が発生することを確認します。')
    const dependencies_ = givenStepSync('slides.md が存在しないディレクトリが指定されている', () => {
      // eslint-disable-next-line @typescript-eslint/require-await -- 同上
      const fs = fakeFs({ doesSlidesMdExist: async () => false })
      return dependencies(spawnResult({}), fs)
    })
    const error = await whenStep('lint を実行する', async () => rejectionOf(runSlideLint({ directory: PROJECT_DIR }, dependencies_)))

    thenStepSync('理由が not-slidev-project の例外が発生する', () => {
      expect(error).toMatchObject({ reason: 'not-slidev-project' })
    })
  })
})

describe('toRelativePath', () => {
  it('Slidev のプロジェクトの配下のパスは、Slidev のプロジェクトからの相対パスにして返す', async () => {
    await explains('`toRelativePath` のテストです。`/a/b` の配下の `/a/b/pages/x.md` を渡した場合に、`pages/x.md` を返すことを確認します。')
    const paths = givenStepSync('Slidev のプロジェクトの /a/b と、その配下の /a/b/pages/x.md がある', () => ({ directory: '/a/b', file: '/a/b/pages/x.md' }))
    const relative = whenStepSync('相対パスにする', () => toRelativePath(paths.directory, paths.file))
    thenStepSync('Slidev のプロジェクトからの相対パス pages/x.md を返す', () => {
      expect(relative).toBe('pages/x.md')
    })
  })

  it('Slidev のプロジェクトの外のパスは、絶対パスのまま返す', async () => {
    await explains('`toRelativePath` のテストです。`/a/b` の外にある `/other/pages/x.md` を渡した場合に、変換せずにそのまま返すことを確認します。')
    const paths = givenStepSync('Slidev のプロジェクトの /a/b と、その外の /other/pages/x.md がある', () => ({ directory: '/a/b', file: '/other/pages/x.md' }))
    const relative = whenStepSync('相対パスにする', () => toRelativePath(paths.directory, paths.file))
    thenStepSync('変換せずにそのまま返す', () => {
      expect(relative).toBe('/other/pages/x.md')
    })
  })

  it('Slidev のプロジェクト自身を指すパスと空文字は、そのまま返す', async () => {
    await explains('`toRelativePath` のテストです。`/a/b` 自身と空文字を渡した場合に、どちらも変換せずにそのまま返すことを確認します。')
    const directory = givenStepSync('Slidev のプロジェクトの /a/b がある', () => '/a/b')
    const results = whenStepSync('Slidev のプロジェクト自身と空文字を相対パスにする', () => ({ self: toRelativePath(directory, '/a/b'), empty: toRelativePath(directory, '') }))
    thenStepSync('どちらも変換せずにそのまま返す', () => {
      expect(results.self).toBe('/a/b')
      expect(results.empty).toBe('')
    })
  })
})
