/**
@module-tag component-integration
*/
// infra/slidev-project/eslint-runner.ts の unit test。eslint bin を argv / cwd を出力する stub に差し替え、
// 子プロセスへ渡す引数と cwd=Slidev のプロジェクトを実 spawn で検証する。

/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { isRecord } from '../../../src/domain/_shared/json.js'
import { doesRangeAllowMajor } from '../../../src/domain/_shared/version-range.js'
import type { DeckLintInput } from '../../../src/domain/slidev-theme/deck-lint-input.js'
import { ESLINT_REINSTALL_FIX, SlideLintRuntimeError } from '../../../src/domain/slidev-project/lint.js'
import {
  ChildProcessEslintRunner,
  resolveEslintBin,
} from '../../../src/infra/slidev-project/eslint-runner.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_LINT')

const HERE = import.meta.dirname
const PLUGIN_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const ASSETS_DIR = path.resolve(PLUGIN_ROOT, 'assets', 'slidev')
const DECK_LINT_CONFIG = path.resolve(ASSETS_DIR, 'deck-lint.env.config.js')
const LINT: DeckLintInput = {
  referencesDirectories: ['/talk/references', '/theme/references'],
  panels: { panel: { width: 400, height: 300 } },
  markerLayouts: ['marked'],
  rules: { 'slidev-pages-lint/no-missing-page': 'error' },
}

const state = { temporaryRoot: '' }

/**
同期の処理が投げた例外を返す。投げなければ undefined を返す。
*/
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

beforeEach(() => {
  const created = mkdtempSync(path.join(tmpdir(), 'pecotv-eslint-runner-'))
  state.temporaryRoot = realpathSync(created)
})

afterEach(() => {
  rmSync(state.temporaryRoot, { recursive: true, force: true })
})

/**
argv と cwd を JSON で吐くだけの eslint 代役を作る。
*/
function writeStubBin(): string {
  const stub = path.join(state.temporaryRoot, 'stub-eslint.cjs')
  writeFileSync(
    stub,
    'process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), deckLint: process.env.PECOTV_DECK_LINT }))\n',
    'utf8',
  )
  return stub
}

describe('ChildProcessEslintRunner', () => {
  it('Slidev のプロジェクトを作業ディレクトリにして、本体の deck lint 設定と JSON 形式の出力で eslint を起動する', async () => {
    await explains('eslint を子プロセスとして起動する `ChildProcessEslintRunner` のテストです。引数と作業ディレクトリを表示する代役を起動した場合に、deck lint の設定と対象の `pages/**/*.md`・`slides.md` が引数に渡されることを確認します。')
    const { projectDirectory, stub } = givenStepSync('Slidev のプロジェクトと、引数と cwd を出力する eslint の代役', () => {
      const projectDirectory = path.join(state.temporaryRoot, 'talk')
      mkdirSync(projectDirectory, { recursive: true })
      const stub = writeStubBin()
      return { projectDirectory, stub }
    })

    const result = await whenStep('代役の eslint を ChildProcessEslintRunner で起動する', () => new ChildProcessEslintRunner(() => stub).run({
      projectDirectory,
      assetsDirectory: ASSETS_DIR,
      deckLintConfig: DECK_LINT_CONFIG,
      lint: LINT,
    }))

    thenStepSync('終了コード 0 で、deck lint の設定と対象を引数に、Slidev のプロジェクトを cwd に、lint を環境変数の JSON に渡して起動する', () => {
      expect(result.exitCode).toBe(0)
      // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
      const observed = JSON.parse(result.stdout) as { argv: string[], cwd: string, deckLint: string }
      expect(observed.argv).toStrictEqual([
        '--no-fix',
        '--config',
        DECK_LINT_CONFIG,
        '--format',
        'json',
        '--no-error-on-unmatched-pattern',
        'pages/**/*.md',
        'slides.md',
      ])
      // flat config の files / ignores は cwd 基準で解決されるため、cwd=Slidev のプロジェクトが成立条件。
      expect(observed.cwd).toBe(projectDirectory)
      // 本体の設定は宣言を読まず、解釈済みの lint の 4 項目を環境変数の JSON で受ける。
      expect(JSON.parse(observed.deckLint)).toStrictEqual(LINT)
    })
  })

  it('glob は、シェルで展開せず、文字列のまま eslint に渡す', async () => {
    await explains('eslint を子プロセスとして起動する `ChildProcessEslintRunner` のテストです。`pages/` の下に複数の Markdown がある場合に、`pages/**/*.md` を展開せず、そのままの文字列で eslint の引数に渡すことを確認します。')
    const { projectDirectory, stub } = givenStepSync('pages の下の 2 つの md と、eslint の代役', () => {
      const projectDirectory = path.join(state.temporaryRoot, 'talk-glob')
      mkdirSync(path.join(projectDirectory, 'pages'), { recursive: true })
      writeFileSync(path.join(projectDirectory, 'pages', 'a.md'), '# a\n', 'utf8')
      writeFileSync(path.join(projectDirectory, 'pages', 'b.md'), '# b\n', 'utf8')
      const stub = writeStubBin()
      return { projectDirectory, stub }
    })

    const observed = await whenStep('代役の eslint を起動して出力を読む', async () => {
      const result = await new ChildProcessEslintRunner(() => stub).run({
        projectDirectory,
        assetsDirectory: ASSETS_DIR,
        deckLintConfig: DECK_LINT_CONFIG,
        lint: LINT,
      })
      // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
      return JSON.parse(result.stdout) as { argv: string[] }
    })

    thenStepSync('glob が展開されず、文字列のまま eslint の引数に渡る', () => {
      expect(observed.argv).toContain('pages/**/*.md')
    })
  })
})

/**
<root>/outer/node_modules/eslint と <root>/outer/inner (assets 役) を作る。
*/
function writeHoistedEslint(options: Readonly<{
  version?: string
  wantRange?: string
  /**
  assets の package.json を書かない (欠落) / 壊す (不正 JSON)。
  */
  templateManifest?: 'missing' | 'broken'
}>): {
  inner: string
  hoistedBin: string
} {
  const outer = path.join(
    state.temporaryRoot,
    `outer-${options.version ?? 'noversion'}-${options.wantRange ?? 'none'}-${options.templateManifest ?? 'ok'}`,
  )
  const inner = path.join(outer, 'inner')
  const hoisted = path.join(outer, 'node_modules', 'eslint')
  mkdirSync(path.join(hoisted, 'bin'), { recursive: true })
  mkdirSync(inner, { recursive: true })
  writeFileSync(
    path.join(hoisted, 'package.json'),
    JSON.stringify({
      name: 'eslint',
      ...(options.version !== undefined && { version: options.version }),
      bin: { eslint: './bin/eslint.js' },
    }),
    'utf8',
  )
  writeFileSync(path.join(hoisted, 'bin', 'eslint.js'), '', 'utf8')
  if (options.templateManifest === 'broken') {
    writeFileSync(path.join(inner, 'package.json'), '{ not json', 'utf8')
  }
  else if (options.templateManifest !== 'missing') {
    writeFileSync(
      path.join(inner, 'package.json'),
      JSON.stringify({
        name: 'inner',
        ...(options.wantRange !== undefined && { devDependencies: { eslint: options.wantRange } }),
      }),
      'utf8',
    )
  }
  return { inner, hoistedBin: path.join(hoisted, 'bin', 'eslint.js') }
}

describe('resolveEslintBin', () => {
  // 解決先のパスは package manager の配置で変わる（pnpm 11 以降の hoisted linker は symlink で共有し、realpath が assets の外になる）。
  // 守るのは「assets/slidev が宣言した版の eslint」。
  it('assets/slidev が宣言した版の eslint を解決する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。実際の `assets/slidev` を渡した場合に、`bin/eslint.js` を解決し、そのバージョンのメジャーが `devDependencies.eslint` の範囲に含まれることを確認します。')
    const assetsDirectory = givenStepSync('実際の assets/slidev', () => ASSETS_DIR)

    const { binPath, resolvedVersion, wantRange, resolvedMajor } = whenStepSync('eslint の bin を解決し、解決した eslint と assets の manifest から版と範囲を読む', () => {
      const binPath = resolveEslintBin(assetsDirectory)
      const resolvedManifestPath = path.join(path.dirname(binPath), '..', 'package.json')
      const resolvedManifest: unknown = JSON.parse(readFileSync(resolvedManifestPath, 'utf8'))
      const assetsManifestPath = path.join(assetsDirectory, 'package.json')
      const assetsManifest: unknown = JSON.parse(readFileSync(assetsManifestPath, 'utf8'))
      const resolvedVersion = isRecord(resolvedManifest) ? String(resolvedManifest['version']) : ''
      const devDependencies = isRecord(assetsManifest) ? assetsManifest['devDependencies'] : undefined
      const wantRange = isRecord(devDependencies) ? String(devDependencies['eslint']) : ''
      const resolvedMajor = Number(resolvedVersion.split('.', 1)[0])
      return { binPath, resolvedVersion, wantRange, resolvedMajor }
    })

    thenStepSync('bin/eslint.js を解決し、その版のメジャーが assets の宣言の範囲に含まれる', () => {
      expect(binPath.endsWith(path.join('bin', 'eslint.js'))).toBe(true)
      expect(doesRangeAllowMajor(wantRange, resolvedMajor), `${resolvedVersion} が ${wantRange} を満たさない`).toBe(true)
    })
  })

  it('eslint がインストールされていない assets を渡すと、解決に失敗して例外が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。`package.json` だけで eslint がない `assets` を渡した場合に、`cannot resolve eslint from` を含む例外が発生することを確認します。')
    const fakeAssets = givenStepSync('package.json だけで eslint の無い assets', () => {
      const fakeAssets = path.join(state.temporaryRoot, 'no-deps-assets')
      mkdirSync(fakeAssets, { recursive: true })
      writeFileSync(path.join(fakeAssets, 'package.json'), '{"name":"fake"}', 'utf8')
      return fakeAssets
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(fakeAssets)))

    thenStepSync('cannot resolve eslint from を含む例外が発生する', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/cannot resolve eslint from/))
      expect(error).toHaveProperty('message', expect.stringContaining(`(fix: ${ESLINT_REINSTALL_FIX})`))
    })
  })

  // 以下 3 セルは assert の判定方式の全域。判定材料は、解決した eslint のメジャーが assets/slidev の devDependencies.eslint の range に収まるかだけで、パスは見ない。
  // 単体配布では eslint がプラグインルートの兄弟（`_npx/<hash>/node_modules/eslint`）に置かれ、パス前置判定では必ず失敗するため。

  it('assets が要求するものと同じメジャーなら、assets の外にある eslint でも使う', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。`assets` の外側に eslint 9.39.4 があり、`assets` が `^9.17.0` を宣言している場合に、その eslint の実行ファイルを返すことを確認します。')
    const { inner, hoistedBin } = givenStepSync('assets の外にある、同じメジャーの eslint 9.39.4', () => {
      const { inner, hoistedBin } = writeHoistedEslint({ version: '9.39.4', wantRange: '^9.17.0' })
      return { inner, hoistedBin }
    })

    const resolved = whenStepSync('eslint の bin を解決する', () => resolveEslintBin(inner))

    thenStepSync('assets の外にある eslint の実行ファイルを返す', () => {
      expect(resolved).toBe(hoistedBin)
    })
  })

  it('assets が要求するものとメジャーが違う eslint は使わず、例外が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。`assets` が `^9.17.0` を宣言し、解決される eslint が 10.2.1 の場合に、`a different major from` を含む例外が発生することを確認します。')
    const inner = givenStepSync('assets の外にある、違うメジャーの eslint', () => {
      // プラグイン側で hoist 構成が変わり CLI 側の eslint 10 系が引かれた場合。
      const { inner } = writeHoistedEslint({ version: '10.2.1', wantRange: '^9.17.0' })
      return inner
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(inner)))

    thenStepSync('a different major from を含む例外が発生する', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/a different major from/))
      expect(error).toHaveProperty('message', expect.stringContaining(`(fix: ${ESLINT_REINSTALL_FIX})`))
    })
  })

  it('assets が eslint を宣言していなければ、例外が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。`assets` が eslint を宣言していない場合は、`does not declare devDependencies.eslint` を含む例外が発生することを確認します。')
    const inner = givenStepSync('eslint を宣言しない assets', () => {
      // 宣言が無いまま通すと「どのメジャーでもよい」ことになり、assert が無効になる (fail-closed)。
      const { inner } = writeHoistedEslint({ version: '9.39.4' })
      return inner
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(inner)))

    thenStepSync('does not declare devDependencies.eslint を含む例外が発生する', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/does not declare devDependencies\.eslint/))
      expect(error).toHaveProperty('message', expect.stringContaining(`(fix: ${ESLINT_REINSTALL_FIX})`))
    })
  })

  it('eslint のバージョンを読み取れなければ、例外が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。解決される eslint の `package.json` に `version` がない場合に、`a different major from` を含む例外が発生することを確認します。')
    const inner = givenStepSync('version の無い eslint', () => {
      // `Number.parseInt('')` は NaN。判定材料が無いまま通すと、assets が想定しない eslint で lint が実行される。
      const { inner } = writeHoistedEslint({ wantRange: '^9.17.0' })
      return inner
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(inner)))

    thenStepSync('a different major from を含む例外が発生する', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/a different major from/))
      expect(error).toHaveProperty('message', expect.stringContaining(`(fix: ${ESLINT_REINSTALL_FIX})`))
    })
  })

  it('バージョンが数字で始まらない場合も、例外が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。解決される eslint の `version` が `next` のように数字で始まらない場合に、`a different major from` を含む例外が発生することを確認します。')
    const inner = givenStepSync('version が next で数字で始まらない eslint', () => {
      const { inner } = writeHoistedEslint({ version: 'next', wantRange: '^9.17.0' })
      return inner
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(inner)))

    thenStepSync('a different major from を含む例外が発生する', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/a different major from/))
      expect(error).toHaveProperty('message', expect.stringContaining(`(fix: ${ESLINT_REINSTALL_FIX})`))
    })
  })

  it('assets に package.json が存在しなければ、SlideLintRuntimeError が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。`assets` に `package.json` がない場合に、`SlideLintRuntimeError` が発生することを確認します。')
    const inner = givenStepSync('package.json の無い assets', () => {
      // range を読む require が try / catch の外にあると、生の MODULE_NOT_FOUND が伝播し、reason 付きの失敗にならない。
      const { inner } = writeHoistedEslint({ version: '9.39.4', templateManifest: 'missing' })
      return inner
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(inner)))

    thenStepSync('SlideLintRuntimeError が cannot read package.json in を含むメッセージで発生する', () => {
      expect(error).toBeInstanceOf(SlideLintRuntimeError)
      expect(error).toHaveProperty('message', expect.stringMatching(/cannot read package\.json in/))
      expect(error).toHaveProperty('message', expect.stringContaining(`(fix: ${ESLINT_REINSTALL_FIX})`))
    })
  })

  it('assets の package.json が不正な JSON でも、SlideLintRuntimeError が発生する', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。`assets` の `package.json` が `{ not json` のように不正な JSON の場合に、`SlideLintRuntimeError` が発生することを確認します。')
    const inner = givenStepSync('package.json が不正な JSON の assets', () => {
      // この場合は Node の package config 検証が先に働くため、上流 (eslint の解決) 側で処理される。
      // どちらで捕まえても reason は eslint-not-launched で揃う。
      const { inner } = writeHoistedEslint({ version: '9.39.4', templateManifest: 'broken' })
      return inner
    })

    const error = whenStepSync('eslint の bin を解決する', () => thrownBy(() => resolveEslintBin(inner)))

    thenStepSync('SlideLintRuntimeError が発生する', () => {
      expect(error).toBeInstanceOf(SlideLintRuntimeError)
    })
  })

  it('assets/slidev は eslint の 10 系を宣言し、解決される eslint も 10 系になる', async () => {
    await explains('eslint の実行ファイルを解決する `resolveEslintBin` のテストです。現在の構成として、実際の `assets/slidev` の `devDependencies.eslint` が 10 系を指し、解決される eslint のメジャーが `10` であることを確認します。')
    const assetsDirectory = givenStepSync('実際の assets/slidev', () => ASSETS_DIR)

    const { assetsManifest, resolved } = whenStepSync('assets の宣言と、解決した eslint の manifest を読む', () => {
      // 現時点で得られた値の固定。メジャーが揃っているため、メジャー判定では plugin root 側の eslint を掴んだかを区別できない。
      // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
      const assetsManifest = JSON.parse(
        readFileSync(path.join(assetsDirectory, 'package.json'), 'utf8'),
      ) as { devDependencies: Record<string, string> }
      const resolvedBin = resolveEslintBin(assetsDirectory)
      const resolvedManifestPath = path.join(path.dirname(resolvedBin), '..', 'package.json')
      // eslint-disable-next-line no-restricted-syntax -- 同上
      const resolved = JSON.parse(readFileSync(resolvedManifestPath, 'utf8')) as { version: string }
      return { assetsManifest, resolved }
    })

    thenStepSync('assets の宣言も、解決した eslint のメジャーも 10 系になる', () => {
      expect(assetsManifest.devDependencies['eslint']).toMatch(/^\^?10\./)
      expect(resolved.version.split('.', 1)[0]).toBe('10')
    })
  })
})
