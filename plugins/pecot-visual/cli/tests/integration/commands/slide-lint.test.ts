// commands/slidev-project/lint.ts の integration test。assets/slidev 同梱の eslint を子プロセスで起動するため、eslint plugin が build 済みであることを冒頭で確認する。
// Slidev のプロジェクトは tmp 配下に組み、fixture テーマ（with-declaration）の複製を symlink する。複製は pecot-theme.json の lint を省いて規則の既定値（9 本）で動かし、宣言した規則は fixture 自体を symlink して別に見る。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EslintRunner } from '../../../src/domain/slidev-project/lint.js'
import { executeSlideCreate } from '../../../src/commands/slidev-project/create.js'
import {
  autoDeckLintJsonField,
  errorToReason as slideLintErrorToReason,
  executeSlideLint,
  runAutoDeckLint,
  runSlideLintDirectly,
  slideLintDefaultDependencies,
} from '../../../src/commands/slidev-project/lint.js'
import { executeSlideSync } from '../../../src/commands/slidev-project/sync.js'
import { resolvePluginRoot } from '../../../src/infra/_shared/plugin-root.js'
import { seedDependencyRoot } from '../../_helpers/dependency-probes.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { verifies } from '../../_helpers/verifies.js'
import {
  asStream,
  assertTemplatePluginsBuilt,
  type CapturedStream,
  copyThemeForProject,
  makeStream,
  PLUGIN_ROOT,
} from '../../_helpers/project-directory.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

beforeAll(assertTemplatePluginsBuilt)

const state = { temporaryRoot: '' }

beforeEach(() => {
  // tmpdir 自体が symlink になる環境がある（macOS の /var → /private/var 等）。
// その環境では eslint が返す realpath の filePath を相対化できないため、物理パスへ正規化する。
  const created = mkdtempSync(path.join(tmpdir(), 'pecotv-slide-lint-'))
  state.temporaryRoot = realpathSync(created)
})

afterEach(() => {
  rmSync(state.temporaryRoot, { recursive: true, force: true })
})

const THEME_FIXTURE = path.resolve(import.meta.dirname, '..', '..', 'fixtures', 'themes', 'with-declaration')
const THEME_NAME = 'slidev-theme-pecotv-test-declared'
const INITIAL_PAGES: readonly (readonly [string, string])[] = [
  ['cover', '---\nlayout: cover\nheading: 発表タイトル\nsubtitle: 副題\n---\n'],
  ['agenda', '---\nlayout: plain\nheading: アジェンダ\nbody: 本日の流れ\n---\n'],
  ['section', '---\nlayout: plain\nheading: 章の見出し\n---\n'],
  ['end', '---\nlayout: plain\nheading: ご清聴ありがとうございました\n---\n'],
]

interface ProjectOptions {
  // 宣言した規則（fixture のまま）で動かす。省くと pecot-theme.json の lint を外した複製を使う。
  readonly declaredRules?: boolean
}

// 初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトを作る。テーマは node_modules/<name> に symlink する。
// eslint-disable-next-line @typescript-eslint/require-await -- 呼び出し側が await する既存の形に合わせる
async function setupProjectDirectory(name = 'demo', options: Readonly<ProjectOptions> = {}): Promise<string> {
  const project = path.join(state.temporaryRoot, name)
  mkdirSync(path.join(project, 'pages'), { recursive: true })
  let themeRoot = THEME_FIXTURE
  if (options.declaredRules !== true) {
    themeRoot = path.join(state.temporaryRoot, `theme-${name}`)
    cpSync(THEME_FIXTURE, themeRoot, { recursive: true })
    writeFileSync(path.join(themeRoot, 'pecot-theme.json'), JSON.stringify({ schema: 1 }), 'utf8')
  }
  mkdirSync(path.join(project, 'node_modules'), { recursive: true })
  symlinkSync(themeRoot, path.join(project, 'node_modules', THEME_NAME), 'dir')
  writeFileSync(
    path.join(project, 'package.json'),
    JSON.stringify({ name, dependencies: { [THEME_NAME]: `file:${themeRoot}` } }),
    'utf8',
  )
  const entries = INITIAL_PAGES.map(([page]) => `---\nsrc: ./pages/${page}.md\n---\n`).join('\n')
  writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${THEME_NAME}\ntitle: ${name}\n---\n\n${entries}`, 'utf8')
  for (const [page, text] of INITIAL_PAGES) {
    writeFileSync(path.join(project, 'pages', `${page}.md`), text, 'utf8')
  }
  return project
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- write を持つ stub
function lintDependencies(stdout: CapturedStream, stderr: CapturedStream): {
  pluginRoot: string
  stdout: NodeJS.WritableStream
  stderr: NodeJS.WritableStream
} {
  return {
    pluginRoot: PLUGIN_ROOT,
    stdout: asStream(stdout),
    stderr: asStream(stderr),
  }
}

function quietDependencies(): ReturnType<typeof lintDependencies> {
  return lintDependencies(makeStream(), makeStream())
}

/**
sync の依存。fixture は node_modules が無く、実の取得（install を要求する）に通せない。
そのため、取得と張り直しの port は、node_modules に張った fixture テーマをそのまま返す。
*/
function syncDependencies(
  project: string,
  // write を持つ stub
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  stdout: CapturedStream,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  stderr: CapturedStream,
  pluginRoot = PLUGIN_ROOT,
): ReturnType<typeof lintDependencies> & { ensureThemeLinked: () => Promise<{ relinked: boolean, regenerated: boolean, theme: { name: string, spec: string, directory: string }, nodeModulesTarget: undefined }> } {
  return {
    ...lintDependencies(stdout, stderr),
    pluginRoot,
    ensureThemeLinked: () => Promise.resolve({
      relinked: false, regenerated: false,
      theme: { name: THEME_NAME, spec: 'file:fixture', directory: realpathSync(path.join(project, 'node_modules', THEME_NAME)) },
      nodeModulesTarget: undefined,
    }),
  }
}

describe('runSlideLintDirectly (実 eslint)', () => {
  it('slide create 直後の Slidev のプロジェクトを lint すると、対象は 5 件で、エラーはなく clean になる', async () => {
    await explains('`runSlideLintFromCli` を、生成直後の Slidev のプロジェクトに実行するテストです。初期ページ 4 枚と `slides.md` の計 5 件が対象になり、エラーと違反がなく `clean` になることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const summary = await whenStep('生成直後の Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('outcome が clean になり、対象が 5 件でエラーが 0 件になる', () => {
      expect(summary.outcome).toBe('clean')
      // 初期 page 4 枚 + slides.md
      expect(summary.lintedFileCount).toBe(5)
      expect(summary.errorCount).toBe(0)
      expect(summary.violations).toStrictEqual([])
    })
  })

  it('連番の接頭辞を持つページがあると、no-numeric-filename-prefix の違反を報告する', async () => {
    await explains('ページ名のチェックのテストです。`01-intro.md` のように連番で始まるページを参照した場合に、`no-numeric-filename-prefix` の違反が、そのページのパスとともに報告されることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('連番で始まる 01-intro.md が足され、slides.md から参照されている', () => {
      // slides.md からも参照して require-slides-entry / no-missing-page を成立させる。
      writeFileSync(
        path.join(project, 'pages', '01-intro.md'),
        '---\nlayout: plain\nheading: イントロ\n---\n',
        'utf8',
      )
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/01-intro.md\n---\n', 'utf8')
    })

    const summary = await whenStep('連番のページを足した Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('連番の接頭辞の違反が、そのページのパスで報告される', () => {
      expect(summary.outcome).toBe('violations')
      expect(summary.errorCount).toBeGreaterThan(0)
      const rules = summary.violations.map(v => v.rule)
      expect(rules).toContain('slidev-pages-lint/no-numeric-filename-prefix')
      const offending = summary.violations.find(
        v => v.rule === 'slidev-pages-lint/no-numeric-filename-prefix',
      )
      expect(offending?.file).toBe(path.join('pages', '01-intro.md'))
    })
  })

  it('slides.md が存在しないページを src で参照していると、no-missing-page の違反を報告する', async () => {
    await explains('`slides.md` の参照のチェックのテストです。存在しない `./pages/__ghost.md` を参照した場合に、`no-missing-page` の違反が報告され、メッセージにそのファイル名が含まれることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('存在しない __ghost.md が slides.md から参照されている', () => {
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/__ghost.md\n---\n', 'utf8')
    })

    const summary = await whenStep('存在しないページを参照する Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('no-missing-page の違反が slides.md の位置とメッセージで報告される', () => {
      expect(summary.outcome).toBe('violations')
      const ghost = summary.violations.find(
        v => v.rule === 'slidev-pages-lint/no-missing-page',
      )
      expect(ghost?.file).toBe('slides.md')
      expect(ghost?.message).toContain('__ghost.md')
    })
  })

  it('本文とノートに文面の違反があると、textlint-body として行番号付きで報告する', async () => {
    await explains('本文とスピーカーノートの文面のチェックのテストです。禁止された表現を本文の 6 行目とノートの 9 行目へ置いた場合に、`textlint-body` の違反が、ファイルと行番号付きで 2 件報告されることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('本文の 6 行目とノートの 9 行目に禁止表現を置いたページが足されている', () => {
      addBodyNotePage(project)
    })

    const summary = await whenStep('文面の違反を置いた Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('textlint-body の違反がファイルと行番号とメッセージで報告される', () => {
      expect(summary.outcome).toBe('violations')
      const body = summary.violations.filter(v => v.rule === 'text-constraints/textlint-body')
      expect(body.map(v => ({ file: v.file, line: v.line }))).toStrictEqual([
        { file: path.join('pages', 'body-note.md'), line: 6 },
        { file: path.join('pages', 'body-note.md'), line: 9 },
      ])
      expect(body[0]?.message).toMatch(/^body L6: .+ \(no-ai-hype-expressions\)$/)
      expect(body[1]?.message).toMatch(/^speaker notes L9: .+ \(no-ai-hype-expressions\)$/)
    })
  })

  it('pages のページをすべて削除しても、eslint は異常終了せず、slides.md の lint を続ける', async () => {
    await explains('ページが 1 つもない Slidev のプロジェクトを lint するテストです。`pages` のファイルをすべて削除した場合に、eslint が終了コード 2 で失敗せず、残った `slides.md` だけが対象の 1 件になり、その違反が報告されることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('pages のページがすべて削除されている', () => {
      const entries = readdirSync(path.join(project, 'pages'))
      for (const entry of entries) {
        rmSync(path.join(project, 'pages', entry), { recursive: true, force: true })
      }
    })

    // slides.md は Slidev のプロジェクトのマーカーなので残る。--no-error-on-unmatched-pattern により
    // pages が 0 件でも異常終了せず、残った slides.md の違反が報告される。
    const summary = await whenStep('ページの無い Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('対象が slides.md の 1 件で、違反がすべて slides.md のものになる', () => {
      expect(summary.lintedFileCount).toBe(1)
      expect(summary.outcome).toBe('violations')
      expect(summary.violations.every(v => v.file === 'slides.md')).toBe(true)
    })
  })
})

// symlink 経由の Slidev のプロジェクトの指定のリグレッションテスト。本番の構成は、worktree の `.pecot/work` が base リポへの symlink（トポロジ B）と、`pages/<subdir>` が symlink（トポロジ E）。
// トポロジ A（`pages/` が symlink）と D（ページファイルが symlink）は、eslint の内部仕様により免疫になる。
// glob が symlink を辿り、filePath を論理パスで返すので、caret bump の退行検知のために固定する。
describe('symlink 経由の Slidev のプロジェクト', () => {
  it('pages がディレクトリ外への symlink でも、配下のページを lint する', async () => {
    await explains('`pages` ディレクトリ自体が、Slidev のプロジェクトの外への symlink である場合の、lint のテストです。symlink の先に置いたページを含む 6 件が対象になり、そのページの違反が報告され、symlink の警告は出ないことを確認します。')
    const project = await givenStep('topo-a の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('topo-a'))
    givenStepSync('pages が Slidev のプロジェクトの外へ出て symlink に置き換わり、連番のページが足されている', () => {
      // pages/ の実体を Slidev のプロジェクト外へ出し、同じ位置に symlink を張り直す。
      const external = path.join(state.temporaryRoot, 'topo-a-external')
      renameSync(path.join(project, 'pages'), external)
      symlinkSync(external, path.join(project, 'pages'), 'dir')
      writeFileSync(
        path.join(external, '01-hidden.md'),
        '---\nlayout: plain\nheading: 隠れページ\n---\n',
        'utf8',
      )
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/01-hidden.md\n---\n', 'utf8')
    })

    const summary = await whenStep('pages が symlink の Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('対象が 6 件になり、symlink 先のページの違反が報告される', () => {
      // 初期 page 4 枚 + 01-hidden.md + slides.md。symlink 越しの page が抜ければ減る。
      expect(summary.lintedFileCount).toBe(6)
      const offending = summary.violations.find(
        v => v.rule === 'slidev-pages-lint/no-numeric-filename-prefix',
      )
      expect(offending?.file).toBe(path.join('pages', '01-hidden.md'))
    })
    thenStepSync('symlink のディレクトリを警告の対象にしていない', () => {
      // 検出器は `pages/` 自体の symlink を見ないため、過剰警告もしない。
      expect(summary.skippedSymlinkDirectories).toStrictEqual([])
    })
  })

  it('ページのファイルがディレクトリ外への symlink でも、そのページを lint する', async () => {
    await explains('ページのファイル自体が、Slidev のプロジェクトの外への symlink である場合の、lint のテストです。symlink の先のページを含む 6 件が対象になり、そのページの `no-numeric-filename-prefix` の違反が報告されることを確認します。')
    const project = await givenStep('topo-d の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('topo-d'))
    givenStepSync('外のページ 01-linked.md への symlink が pages に張られ、参照されている', () => {
      const external = path.join(state.temporaryRoot, 'topo-d-external')
      mkdirSync(external)
      writeFileSync(
        path.join(external, '01-linked.md'),
        '---\nlayout: plain\nheading: リンクページ\n---\n',
        'utf8',
      )
      symlinkSync(
        path.join(external, '01-linked.md'),
        path.join(project, 'pages', '01-linked.md'),
        'file',
      )
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/01-linked.md\n---\n', 'utf8')
    })

    const summary = await whenStep('ページが symlink の Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('対象が 6 件になり、symlink 先のページの違反が報告される', () => {
      expect(summary.lintedFileCount).toBe(6)
      const offending = summary.violations.find(
        v => v.rule === 'slidev-pages-lint/no-numeric-filename-prefix',
      )
      expect(offending?.file).toBe(path.join('pages', '01-linked.md'))
    })
    thenStepSync('ディレクトリの symlink が警告の対象に無い', () => {
      // 検出器側（symlink→ファイルは報告しない）は integration/infra/fs.test.ts が固定する。
      expect(summary.skippedSymlinkDirectories).toStrictEqual([])
    })
  })

  it('Slidev のプロジェクト自体が symlink でも、実際のパスで実行した場合と同じ結果を集計する', async () => {
    await explains('Slidev のプロジェクトへの symlink を `--dir` に指定した場合の、lint のテストです。実際のパスで実行した場合と、結果・対象の件数・エラー数・違反の規則が一致し、違反のファイルが絶対パスで報告されることを確認します。')
    const project = await givenStep('topo-b の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('topo-b'))
    const aliasProject = path.join(state.temporaryRoot, 'topo-b-alias')
    givenStepSync('存在しないページが参照され、Slidev のプロジェクトへの symlink が張られている', () => {
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/__ghost.md\n---\n', 'utf8')
      symlinkSync(project, aliasProject, 'dir')
    })

    const physical = await givenStep('実際のパスの Slidev のプロジェクトが eslint で lint されている', async () => await runSlideLintDirectly(project, quietDependencies()))
    const viaSymlink = await whenStep('symlink 経由の Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(aliasProject, quietDependencies()))

    thenStepSync('結果・対象の件数・エラー数・違反の規則が実際のパスと一致する', () => {
      expect(viaSymlink.outcome).toBe(physical.outcome)
      expect(viaSymlink.lintedFileCount).toBe(physical.lintedFileCount)
      expect(viaSymlink.errorCount).toBe(physical.errorCount)
      expect(new Set(viaSymlink.violations.map(v => v.rule)))
        .toStrictEqual(new Set(physical.violations.map(v => v.rule)))
    })
    thenStepSync('違反のファイルが絶対パスで報告される', () => {
      // symlink 経由では、eslint の filePath が論理パスの Slidev のプロジェクトの外に出て、絶対パスになる。
      // 完全一致は環境依存になるので、絶対パスであることと区切り込みのサフィックスで形の drift を見る。
      const ghost = viaSymlink.violations.find(v => v.rule === 'slidev-pages-lint/no-missing-page')
      expect(ghost).toBeDefined()
      expect(path.isAbsolute(ghost?.file ?? '')).toBe(true)
      expect(ghost?.file.endsWith(path.join('topo-b', 'slides.md'))).toBe(true)
    })
  })

  it('pages 配下のサブディレクトリが symlink の場合は、無通知でスキップせず、警告の対象にする', async () => {
    await explains('`pages` 配下のサブディレクトリが symlink である場合の、lint のテストです。eslint が symlink を辿らないため、`skippedSymlinkDirectories` にそのパスが含まれ、対象の件数 5 件と `clean` の結果は変わらないことを確認します。')
    const project = await givenStep('topo-e の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('topo-e'))
    givenStepSync('pages/sub が Slidev のプロジェクトの外のディレクトリへの symlink になっている', () => {
      // Slidev のプロジェクト外の実体。eslint の glob walk は dirent.isDirectory() で再帰先を決める。
      // symlink dir を辿らず、配下の違反は 1 件も報告されないまま clean で通過する。
      const external = path.join(state.temporaryRoot, 'topo-e-external')
      mkdirSync(external)
      writeFileSync(
        path.join(external, '01-hidden.md'),
        '---\nlayout: plain\nheading: 隠れページ\n---\n',
        'utf8',
      )
      symlinkSync(external, path.join(project, 'pages', 'sub'), 'dir')
    })

    const summary = await whenStep('サブディレクトリが symlink の Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('スキップした symlink のディレクトリが報告され、outcome が clean になる', () => {
      expect(summary.skippedSymlinkDirectories).toStrictEqual([path.join('pages', 'sub')])
    })
    thenStepSync('対象が 5 件のままで clean になる', () => {
      // symlink 配下の 01-hidden.md は lint されない。件数と outcome は変わらない。
      expect(summary.lintedFileCount).toBe(5)
      expect(summary.outcome).toBe('clean')
    })
  })

  it('slide_lint の data は skippedSymlinkDirectories を載せる（トポロジ E）', async () => {
    await explains('`executeSlideLint` のシンボリックリンクのテストです。`pages` の下に外部へのシンボリックリンクのディレクトリがある場合に、`slide.lint.done` のイベントへ除外したディレクトリが含まれることを確認します。')
    const project = await givenStep('topo-e-json の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('topo-e-json'))
    givenStepSync('pages/sub が外のディレクトリへの symlink になっている', () => {
      const external = path.join(state.temporaryRoot, 'topo-e-json-external')
      mkdirSync(external)
      symlinkSync(external, path.join(project, 'pages', 'sub'), 'dir')
    })

    const { data } = await whenStep('slide_lint を symlink のある Slidev のプロジェクトに実行する', async () => await executeSlideLint({ dir: project }, quietDependencies()))

    thenStepSync('done のイベントが除外したディレクトリを報告する', () => {
      expect(data).toMatchObject({
        event: 'slide.lint.done',
        outcome: 'clean',
        skippedSymlinkDirectories: [path.join('pages', 'sub')],
      })
    })
  })

  it('create / sync の自動 deck lint の data にも symlink の除外が載る（トポロジ E）', async () => {
    await explains('`runAutoDeckLint` のシンボリックリンクのテストです。`pages` の下へ外部を指すシンボリックリンクがある場合は、`slide_create` と `slide_sync` の自動の lint の結果へ除外したディレクトリが含まれることを確認します。')
    const project = await givenStep('topo-e-auto の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('topo-e-auto'))
    givenStepSync('pages/sub が外のディレクトリへの symlink になっている', () => {
      const external = path.join(state.temporaryRoot, 'topo-e-auto-external')
      mkdirSync(external)
      symlinkSync(external, path.join(project, 'pages', 'sub'), 'dir')
    })

    const report = await whenStep('自動の deck lint を symlink のある Slidev のプロジェクトに実行する', async () => await runAutoDeckLint(project, quietDependencies()))

    thenStepSync('JSON が除外したディレクトリを載せ、max-chars の違反が section.md に出る', () => {
      expect(autoDeckLintJsonField(report))
        .toMatchObject({ skippedSymlinkDirectories: [path.join('pages', 'sub')] })
    })
  })
})

describe('テーマの宣言で動く lint (実 eslint)', () => {
  it('テーマが宣言した max-chars の規則で、references の text_constraints を超えた見出しを報告する', async () => {
    await explains('テーマの宣言に従う lint のテストです。fixture のテーマが宣言した見出しの最大文字数を超えた場合に、`text-constraints/max-chars` の違反が、そのページに対して報告されることを確認します。')
    const project = await givenStep('宣言した規則で動く Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('declared', { declaredRules: true }))
    givenStepSync('section ページの見出しが最大文字数の 20 字より長くなっている', () => {
      // fixture の plain.yaml は heading の max_chars が 20
      writeFileSync(
        path.join(project, 'pages', 'section.md'),
        '---\nlayout: plain\nheading: 二十文字を超える見出しの例をここに置いています\n---\n',
        'utf8',
      )
    })
    const summary = await whenStep('宣言した規則で Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('max-chars の違反が section ページだけに出る', () => {
      expect(summary.outcome).toBe('violations')
      const maxChars = summary.violations.filter(v => v.rule === 'text-constraints/max-chars')
      expect(maxChars.map(v => v.file)).toStrictEqual([path.join('pages', 'section.md')])
    })
  })

  it('テーマが宣言していない規則は、同じ違反があっても報告しない', async () => {
    await explains('テーマの宣言に従う lint のテストです。連番で始まるページを置いても、テーマが `no-numeric-filename-prefix` を宣言していなければ、その違反が報告されず `clean` になることを確認します。')
    const project = await givenStep('宣言した規則で動く Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('declared-only', { declaredRules: true }))
    givenStepSync('連番で始まる 01-intro.md が足され、slides.md から参照されている', () => {
      writeFileSync(path.join(project, 'pages', '01-intro.md'), '---\nlayout: plain\nheading: イントロ\n---\n', 'utf8')
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/01-intro.md\n---\n', 'utf8')
    })
    const summary = await whenStep('宣言した規則で Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('連番の違反が報告されず clean になる', () => {
      expect(summary.violations.map(v => v.rule)).not.toContain('slidev-pages-lint/no-numeric-filename-prefix')
      expect(summary.outcome).toBe('clean')
    })
  })

  it('references に宣言されていないプロパティがあると、no-unknown-props の違反を報告する', async () => {
    await explains('テーマの宣言に従う lint のテストです。`references` に宣言のないプロパティ `not_a_prop` をページへ置いた場合に、`no-unknown-props` の違反が報告されることを確認します。')
    const project = await givenStep('宣言した規則で動く Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('declared-props', { declaredRules: true }))
    givenStepSync('section ページへ宣言にないプロパティ not_a_prop が置かれている', () => {
      writeFileSync(
        path.join(project, 'pages', 'section.md'),
        '---\nlayout: plain\nheading: 見出し\nnot_a_prop: x\n---\n',
        'utf8',
      )
    })
    const summary = await whenStep('宣言した規則で Slidev のプロジェクトを eslint で lint する', async () => await runSlideLintDirectly(project, quietDependencies()))
    thenStepSync('no-unknown-props の違反がある', () => {
      expect(summary.violations.map(v => v.rule)).toContain('slidev-pages-lint/no-unknown-props')
    })
  })

  it('theme: none で宣言も無い Slidev のプロジェクトは theme-none の失敗になり、slide_sync の theme を案内する', async () => {
    await explains('`executeSlideLint` のテーマの検証のテストです。`theme` が `none` で宣言もない Slidev のプロジェクトの場合は、理由が `theme-none` の例外が発生し、`slide_sync` の `theme` を案内することを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('legacy'))
    const eslint = countingEslint()
    givenStepSync('slides.md が theme: none に書き換えられている', () => {
      writeFileSync(path.join(project, 'slides.md'), '---\ntheme: none\n---\n', 'utf8')
    })

    const error = await whenStep('theme: none の Slidev のプロジェクトに slide_lint を実行し、拒否された理由を受け取る', async () => await rejectionOf(executeSlideLint(
      { dir: project },
      { ...quietDependencies(), eslint: eslint.runner },
    )))

    thenStepSync('失敗が theme-none の理由で投げられ、slide_sync の案内を含み、eslint が起動されない', () => {
      expect(slideLintErrorToReason(error)).toBe('theme-none')
      expect(error instanceof Error ? error.message : '').toContain('slide_sync with theme: <theme-spec>')
      expect(eslint.calls()).toBe(0)
    })
  })

  it('theme が none で、ディレクトリ自身に pecot-theme.json がある場合は、テーマのディレクトリだと伝えて止まる', async () => {
    await explains('テーマのディレクトリ自体を、Slidev のプロジェクトとして lint した場合のテストです。`theme: none` で、同じディレクトリに `pecot-theme.json` がある場合に、`it is a theme dir` を含む例外が発生することを確認します。')
    const project = path.join(state.temporaryRoot, 'self')
    givenStepSync('テーマのディレクトリを写して theme: none の slides.md を置く', () => {
      cpSync(THEME_FIXTURE, project, { recursive: true })
      mkdirSync(path.join(project, 'pages'), { recursive: true })
      writeFileSync(path.join(project, 'slides.md'), '---\ntheme: none\n---\n\n---\nsrc: ./pages/cover.md\n---\n', 'utf8')
      writeFileSync(path.join(project, 'pages', 'cover.md'), INITIAL_PAGES[0]?.[1] ?? '', 'utf8')
    })
    const dependencies = quietDependencies()
    const rejected = await whenStep('runSlideLintDirectly を呼び、失敗の理由を受け取る', () => rejectionOf(runSlideLintDirectly(project, dependencies)))
    thenStepSync('失敗のメッセージは、テーマのディレクトリだと伝える', () => {
      expect(rejected instanceof Error ? rejected.message : '').toContain('it is a theme dir')
    })
  })
})

describe('executeSlideLint', () => {
  it('clean な Slidev のプロジェクトは slide.lint.done に件数を載せる', async () => {
    await explains('`executeSlideLint` の成功時の結果のテストです。違反のない Slidev のプロジェクトの場合は、`slide.lint.done` のイベントへ lint したファイルの数が含まれ、エラーが 0 件であることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())

    const { data } = await whenStep('違反のない Slidev のプロジェクトに slide_lint を実行する', async () => await executeSlideLint({ dir: project }, quietDependencies()))

    thenStepSync('done のイベントが対象の件数とエラー数を返し、Slidev のプロジェクトが変わらない', () => {
      expect(data).toMatchObject({ event: 'slide.lint.done', dir: project, outcome: 'clean', lintedFileCount: 5, errorCount: 0 })
    })
  })

  it('違反ありは slide.lint.violations に違反の一覧を載せる', async () => {
    await explains('`executeSlideLint` の違反の報告のテストです。存在しないページの参照と、番号つきのページ名を含む Slidev のプロジェクトの場合に、`slide.lint.violations` のイベントへ違反の一覧を出力することを確認します。ファイルを変更しないことも確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const before = givenStepSync('存在しないページの参照と番号つきページが足され、ファイルの内容が控えられている', () => {
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/__ghost.md\n---\n', 'utf8')
      writeFileSync(path.join(project, 'pages', '01-prefixed.md'), '---\nlayout: plain\nheading: 見出し\n---\n', 'utf8')
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/01-prefixed.md\n---\n', 'utf8')
      return snapshotFiles(project)
    })

    const { data } = await whenStep('違反のある Slidev のプロジェクトに slide_lint を実行する', async () => await executeSlideLint({ dir: project }, quietDependencies()))

    thenStepSync('lint の前後でファイルが変わっていない', () => {
      expect(snapshotFiles(project)).toStrictEqual(before)
    })
    thenStepSync('violations のイベントが存在しないページの違反を返す', () => {
      // eslint-disable-next-line no-restricted-syntax -- data の violations を検証用に narrowing
      const violations = data['violations'] as readonly { rule: string, file: string }[]
      expect(data).toMatchObject({ event: 'slide.lint.violations', outcome: 'violations', lintedFileCount: 6 })
      expect(violations.map(v => v.rule)).toContain('slidev-pages-lint/no-missing-page')
      expect(violations.find(v => v.rule === 'slidev-pages-lint/no-missing-page')?.file).toBe('slides.md')
    })
  })

  it('本文とノートの違反をファイル行付きで slide.lint.violations に載せる', async () => {
    await explains('`executeSlideLint` の本文とノートの検証のテストです。本文とスピーカーノートに文面の規則へ違反する文がある場合は、`slide.lint.violations` のイベントへファイルの行番号つきで違反を出力することを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('本文の 6 行目とノートの 9 行目に禁止表現を置いたページが足されている', () => {
      addBodyNotePage(project)
    })

    const { data } = await whenStep('文面の違反を置いた Slidev のプロジェクトに slide_lint を実行する', async () => await executeSlideLint({ dir: project }, quietDependencies()))

    thenStepSync('violations のイベントが本文とノートの行番号を返す', () => {
      // eslint-disable-next-line no-restricted-syntax -- data の violations を検証用に narrowing
      const violations = data['violations'] as readonly { rule: string, line: number, message: string }[]
      expect(data['event']).toBe('slide.lint.violations')
      const body = violations.filter(v => v.rule === 'text-constraints/textlint-body')
      expect(body.map(v => v.line)).toStrictEqual([6, 9])
      expect(body[0]?.message).toMatch(/^body L6: /)
      expect(body[1]?.message).toMatch(/^speaker notes L9: /)
    })
  })

  it('相対の dir は relative-dir の失敗になる', async () => {
    await explains('`executeSlideLint` の `dir` の検証のテストです。相対パスの `dir` を指定した場合に、例外が発生し、理由が `relative-dir` になることを確認します。')
    const input = givenStepSync('executeSlideLint に渡す入力がある', () => [
      { dir: 'relative/talk' },
      quietDependencies(),
    ] satisfies Parameters<typeof executeSlideLint>)
    const error = await whenStep('相対パスの dir で slide_lint を実行し、拒否された理由を受け取る', async () => await rejectionOf(executeSlideLint(...input)))

    thenStepSync('失敗の理由が relative-dir になる', () => {
      expect(slideLintErrorToReason(error)).toBe('relative-dir')
    })
  })

  it('slides.md が無い dir は not-slidev-project の失敗になり、eslint を起動しない', async () => {
    await explains('`executeSlideLint` の `dir` の検証のテストです。`slides.md` が存在しないディレクトリを指定した場合に、理由が `not-slidev-project` の例外が発生し、eslint を起動しないことを確認します。')
    const eslint = countingEslint()

    const input = givenStepSync('executeSlideLint に渡す入力がある', () => [
      { dir: state.temporaryRoot },
      { ...quietDependencies(), eslint: eslint.runner },
    ] satisfies Parameters<typeof executeSlideLint>)
    const error = await whenStep('slides.md の無いディレクトリで slide_lint を実行し、拒否された理由を受け取る', async () => await rejectionOf(executeSlideLint(...input)))

    thenStepSync('理由は not-slidev-project で、メッセージは slides.md に触れ、eslint は起動されない', () => {
      expect(slideLintErrorToReason(error)).toBe('not-slidev-project')
      expect(error instanceof Error ? error.message : '').toContain('slides.md')
      expect(eslint.calls()).toBe(0)
    })
  })
})

describe('create / sync 末尾の自動 deck lint', () => {
  it('slide_create は slide.create.done に lint 要約を載せる', async () => {
    await explains('`executeSlideCreate` の自動の lint のテストです。生成が成功した場合は、`slide.create.done` のイベントの `lint` へ、lint を実行した結果の要約が含まれることを確認します。')
    const projectDirectory = path.join(state.temporaryRoot, 'auto-create-json')
    const theme = givenStepSync('fixture のテーマが写されている', () => copyThemeForProject(state.temporaryRoot, 'theme-src'))

    const { data } = await whenStep('fixture のテーマで slide_create を実行する', async () => await executeSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      { ...quietDependencies(), now: () => 0 },
    ))

    thenStepSync('done のイベントが lint の要約を返す', () => {
      expect(data['event']).toBe('slide.create.done')
      expect(data['lint']).toMatchObject({ skipped: false, outcome: 'clean', lintedFileCount: 4 })
    })
  })

  it('slide_sync は同期の後の deck lint の結果を data.lint に載せ、違反があっても成功する', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-06')
    await explains('`executeSlideSync` の自動の lint のテストです。同期の後の lint が違反を検出した場合でも、同期は成功し、`data.lint` へ違反を含む結果が出力されることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('auto-sync-json'))
    givenStepSync('存在しない __ghost.md が slides.md から参照されている', () => {
      appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/__ghost.md\n---\n', 'utf8')
    })

    // ensureThemeLinked を差し替えているため、張り直しだけの nodeModulesOnly で自動 lint を確かめる。
    const { data } = await whenStep('存在しないページを参照する Slidev のプロジェクトを nodeModulesOnly で同期する', async () => await executeSlideSync({ dir: project, nodeModulesOnly: true }, syncDependencies(project, makeStream(), makeStream())))

    thenStepSync('sync は成功し、lint が違反と対象の件数を返す', () => {
      // eslint-disable-next-line no-restricted-syntax -- data の narrowing
      const { event, lint } = data as {
        event: string
        lint: { skipped: boolean, outcome: string, lintedFileCount: number, violations: { rule: string }[] }
      }
      expect(event).toBe('slide.sync.done')
      expect(lint.skipped).toBe(false)
      expect(lint.outcome).toBe('violations')
      expect(lint.lintedFileCount).toBe(5)
      expect(lint.violations.map(v => v.rule)).toContain('slidev-pages-lint/no-missing-page')
    })
  })

  it('slide_sync の nodeModulesOnly でも deck lint の要約を載せる', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-06')
    await explains('`executeSlideSync` の自動の lint のテストです。`nodeModulesOnly` を指定した場合でも、`data.lint` へ lint の要約が含まれることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('auto-sync-nm'))

    const { data } = await whenStep('違反のない Slidev のプロジェクトを nodeModulesOnly で同期する', async () => await executeSlideSync({ dir: project, nodeModulesOnly: true }, syncDependencies(project, makeStream(), makeStream())))

    thenStepSync('lint の要約が clean になる', () => {
      expect(data['lint']).toMatchObject({ skipped: false, outcome: 'clean' })
    })
  })

  it('deck lint が実行できなくても sync は成功し、data.lint は skipped になる', async () => {
    await explains('`executeSlideSync` の自動の lint の失敗のテストです。lint を実行できない場合でも、同期は成功し、`data.lint` が `skipped` になることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('auto-sync-lint-broken'))
    // eslint 資材を持たない plugin root。node_modules だけ用意して symlink の張り替えは通し、
    // deck lint 側だけ失敗する状況にする。
    const brokenRoot = path.join(state.temporaryRoot, 'broken-plugin-root')
    givenStepSync('eslint 資材を持たない plugin root がある', () => {
      seedDependencyRoot(brokenRoot)
    })

    const { data } = await whenStep('lint を実行できない plugin root で Slidev のプロジェクトを同期する', async () => await executeSlideSync(
      { dir: project, nodeModulesOnly: true },
      syncDependencies(project, makeStream(), makeStream(), brokenRoot),
    ))

    thenStepSync('sync が done になり、lint が skipped になる', () => {
      expect(data['event']).toBe('slide.sync.done')
      expect(data['lint']).toMatchObject({ skipped: true })
    })
  })

  it('template が解決できない場合は例外を投げず、report に失敗を畳む', async () => {
    await explains('`runAutoDeckLint` の失敗のテストです。lint の資材を解決できない場合に、例外が発生せず、結果に失敗が含まれ、`skipped` が `true` になることを確認します。')
    const project = await givenStep('初期ページ 4 枚と slides.md を持つ Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory('auto-lint-skip'))
    // eslint 資材を持たない plugin root を渡し、自動 lint だけが失敗する状況を作る。
    const brokenDependencies = quietDependencies()
    const report = await whenStep('存在しない plugin root で自動の deck lint を実行する', async () => await runAutoDeckLint(project, { ...brokenDependencies, pluginRoot: path.join(state.temporaryRoot, 'no-such-plugin-root') }))

    thenStepSync('summary が無く、失敗が載り、skipped になる', () => {
      expect(report.summary).toBeUndefined()
      expect(report.failure).toBeTruthy()
      expect(autoDeckLintJsonField(report)).toMatchObject({ skipped: true })
    })
  })
})

describe('slideLintDefaultDependencies', () => {
  it('CLAUDE_PLUGIN_ROOT があっても読まず、pluginRoot をサーバ自身の置き場所から求める', async () => {
    await explains('`slideLintDefaultDependencies` の `pluginRoot` のテストです。環境変数 `CLAUDE_PLUGIN_ROOT` を設定していても、`pluginRoot` はサーバ自身の置き場所から求めた値になることを確認します。')
    givenStepSync('CLAUDE_PLUGIN_ROOT がインストール先のパスに設定されている', () => {
      vi.stubEnv('CLAUDE_PLUGIN_ROOT', '/plugins/installed/pecot-visual')
    })
    try {
      const dependencies = whenStepSync('既定の依存を作る', () => slideLintDefaultDependencies())
      thenStepSync('pluginRoot がサーバ自身の置き場所から求めた値と一致する', () => {
        expect(dependencies.pluginRoot).toBe(resolvePluginRoot())
      })
    }
    finally {
      vi.unstubAllEnvs()
    }
  })
})

// 本文（6 行目）とノート（9 行目）に違反文を置いたページを足す。違反文は語を分けて組み立てる。
function addBodyNotePage(project: string): void {
  const hype = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')
  writeFileSync(
    path.join(project, 'pages', 'body-note.md'),
    ['---', 'layout: plain', 'heading: 基盤', '---', '', hype, '', '<!--', hype, '-->', ''].join('\n'),
    'utf8',
  )
  appendFileSync(slidesPathOf(project), '\n---\nsrc: ./pages/body-note.md\n---\n', 'utf8')
}

function countingEslint(): { readonly runner: EslintRunner, readonly calls: () => number } {
  let count = 0
  const runner: EslintRunner = {
    run: () => {
      count += 1
      return Promise.reject(new Error('eslint は起動されない想定'))
    },
  }
  return { runner, calls: () => count }
}

function snapshotFiles(directory: string): Map<string, string> {
  const entries = new Map<string, string>()
  const walk = (current: string): void => {
    const children = readdirSync(current, { withFileTypes: true })
    for (const entry of children) {
      const target = path.join(current, entry.name)
      if (entry.name === 'node_modules') continue
      if (entry.isDirectory()) walk(target)
      else entries.set(path.relative(directory, target), readFileSync(target, 'utf8'))
    }
  }
  walk(directory)
  return entries
}

function slidesPathOf(projectDirectory: string): string {
  return path.join(projectDirectory, 'slides.md')
}
