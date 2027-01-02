/**
@module-tag component-integration
*/
// infra/slidev-project/fs.ts の追加検証（setupPublicSlides / assertDependencyRootAvailable の各分岐の外周ケース）。
// node_modules の組み立て（linkNodeModules）は src/infra/slidev-project/tests/node-modules.test.ts が見る。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  assertDependencyRootAvailable,
  listSkippedSymlinkPageDirectories,
  setupPublicSlides,
} from '../../../src/infra/slidev-project/fs.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { SlideCreateRuntimeError } from '../../../src/domain/slidev-project/errors.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { seedDependencyRoot } from '../../_helpers/dependency-probes.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_CREATE')

const temporaryRoot = useTemporaryDirectory('pecotv-fs-test-')

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

describe('assertDependencyRootAvailable', () => {
  it('node_modules が存在しない依存ルートを検証すると、理由付きで symlink-failed の例外が発生する', async () => {
    await explains('`assertDependencyRootAvailable` のテストです。`node_modules` が存在しない依存ルートを渡した場合に、`SlideCreateRuntimeError` の例外が発生することを確認します。')
    const root = temporaryRoot('no-node-modules')
    givenStepSync('node_modules の無い依存ルートがある', () => {
      mkdirSync(root)
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
    })
    const thrown = await whenStep('依存ルートを検証する', async () => await rejectionOf(Promise.try(() => {
      assertDependencyRootAvailable(root)
    })))
    thenStepSync('node_modules が無いと伝える SlideCreateRuntimeError の例外が発生する', () => {
      expect(thrown).toBeInstanceOf(SlideCreateRuntimeError)
      expect(thrown instanceof Error ? thrown.message : '').toMatch(/node_modules not found/)
    })
  })

  it('node_modules が存在する依存ルートを検証しても、例外が発生しない', async () => {
    await explains('`assertDependencyRootAvailable` のテストです。`node_modules` を用意した依存ルートを渡した場合に、例外が発生しないことを確認します。')
    const root = temporaryRoot('plugin')
    givenStepSync('node_modules を持つ依存ルートがある', () => {
      seedDependencyRoot(root)
    })
    const thrown = await whenStep('依存ルートを検証する', async () => await rejectionOf(Promise.try(() => {
      assertDependencyRootAvailable(root)
    })))

    thenStepSync('例外が発生しない', () => {
      expect(thrown).toBeUndefined()
    })
  })
})

describe('setupPublicSlides', () => {
  it('public/slides の下に images・diagrams・html を作成し、public/assets は作成しない', async () => {
    await explains('`setupPublicSlides` のテストです。生成先を渡した場合に、`public` の下が `slides` だけで、`slides` の下が `diagrams`・`html`・`images` になることを確認します。')
    const destination = temporaryRoot('dest')
    givenStepSync('生成先がある', () => {
      mkdirSync(destination)
    })

    await whenStep('public/slides を作る', async () => {
      await setupPublicSlides(destination)
    })

    thenStepSync('public の下に slides だけがあり、その下に diagrams・html・images が並ぶ', () => {
      expect(readdirSync(path.join(destination, 'public'))).toEqual(['slides'])
      expect(readdirSync(path.join(destination, 'public', 'slides')).toSorted(compareStrings)).toEqual(['diagrams', 'html', 'images'])
    })
  })

  it('生成先がまだ存在しなくても、親のディレクトリから作成する', async () => {
    await explains('`setupPublicSlides` のテストです。親のディレクトリを含めて存在しない生成先を渡した場合に、`public/slides/images` が作成されることを確認します。')
    const destination = givenStepSync('親のディレクトリも存在しない生成先がある', () => temporaryRoot('not-yet', 'dest'))

    await whenStep('存在しない生成先に public/slides を作る', async () => {
      await setupPublicSlides(destination)
    })

    thenStepSync('public/slides/images が作成されている', () => {
      expect(existsSync(path.join(destination, 'public', 'slides', 'images'))).toBe(true)
    })
  })
})

function makeProject(name: string): string {
  const project = temporaryRoot(name)
  mkdirSync(path.join(project, 'pages'), { recursive: true })
  return project
}

describe('listSkippedSymlinkPageDirectories', () => {
  // 本番トリガーは、worktree の `.pecot/work` が base への symlink になっている構成など。
  // Slidev のプロジェクトの `pages/` 配下に symlink dir を置くと、eslint が配下を 1 件も lint しない。
  it('pages が存在しない Slidev のプロジェクトでは、空の配列を返す', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。`pages` ディレクトリがない Slidev のプロジェクトを渡した場合に、空の配列が返ることを確認します。')
    const project = temporaryRoot('no-pages')
    givenStepSync('pages の無い Slidev のプロジェクトがある', () => {
      mkdirSync(project)
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('空の配列になる', () => {
      expect(skipped).toStrictEqual([])
    })
  })

  it('symlink を含まない pages では、空の配列を返す', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。実際のサブディレクトリだけがある `pages` を渡した場合に、空の配列が返ることを確認します。')
    const project = makeProject('plain')
    givenStepSync('実際のサブディレクトリだけの pages がある', () => {
      mkdirSync(path.join(project, 'pages', 'sub'))
      writeFileSync(path.join(project, 'pages', 'sub', 'a.md'), 'x')
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('空の配列になる', () => {
      expect(skipped).toStrictEqual([])
    })
  })

  it('リンク先がディレクトリの symlink は、Slidev のプロジェクトからの相対パスで返す', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。`pages` の下に、外部のディレクトリを指す symlink がある場合に、`pages/sub` のような Slidev のプロジェクトからの相対パスが返ることを確認します。')
    const project = makeProject('symlinked')
    const external = temporaryRoot('external')
    givenStepSync('外部のディレクトリを指す symlink が置かれている', () => {
      mkdirSync(external)
      symlinkSync(external, path.join(project, 'pages', 'sub'), 'dir')
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('Slidev のプロジェクトからの相対パスになる', () => {
      expect(skipped).toStrictEqual([path.join('pages', 'sub')])
    })
  })

  it('実際のサブディレクトリは再帰して探索し、その中の symlink のディレクトリも検出する', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。`pages/deep` の中に symlink のディレクトリがある場合に、`pages/deep/sub` が返ることを確認します。')
    const project = makeProject('nested')
    const external = temporaryRoot('external-nested')
    givenStepSync('サブディレクトリの中に symlink が置かれている', () => {
      mkdirSync(external)
      mkdirSync(path.join(project, 'pages', 'deep'))
      symlinkSync(external, path.join(project, 'pages', 'deep', 'sub'), 'dir')
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('Slidev のプロジェクトからの相対パスになる', () => {
      expect(skipped).toStrictEqual([path.join('pages', 'deep', 'sub')])
    })
  })

  // symlink→ファイルは eslint が実際に lint するため、報告不要。
  // lint される側は integration/commands/slide-lint.test.ts のトポロジ D が固定する。
  it('リンク先がファイルの symlink は、報告しない', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。`pages` の下に、ファイルを指す symlink だけがある場合に、eslint はそのファイルを lint するため、空の配列が返ることを確認します。')
    const project = makeProject('linked-file')
    const externalFile = temporaryRoot('external.md')
    givenStepSync('ファイルを指す symlink が置かれている', () => {
      writeFileSync(externalFile, 'x')
      symlinkSync(externalFile, path.join(project, 'pages', 'linked.md'), 'file')
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('空の配列になる', () => {
      expect(skipped).toStrictEqual([])
    })
  })

  it('リンク先が存在しない symlink は、報告しない', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。`pages` の下に、存在しないパスを指す symlink がある場合に、空の配列が返ることを確認します。')
    const project = makeProject('dangling-link')
    givenStepSync('リンク先の無い symlink が置かれている', () => {
      symlinkSync(temporaryRoot('gone'), path.join(project, 'pages', 'dangling'), 'dir')
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('空の配列になる', () => {
      expect(skipped).toStrictEqual([])
    })
  })

  it('symlink のディレクトリが複数ある場合は、名前順に並べて返す', async () => {
    await explains('`listSkippedSymlinkPageDirectories` のテストです。`zeta`・`alpha`・`mid` の順に作成した symlink のディレクトリが、`alpha`・`mid`・`zeta` の順に返ることを確認します。')
    const project = makeProject('sorted')
    const external = temporaryRoot('external-sorted')
    givenStepSync('zeta・alpha・mid の順に symlink が置かれている', () => {
      mkdirSync(external)
      for (const name of ['zeta', 'alpha', 'mid']) {
        symlinkSync(external, path.join(project, 'pages', name), 'dir')
      }
    })
    const skipped = await whenStep('スキップされる symlink を列挙する', async () => await listSkippedSymlinkPageDirectories(project))
    thenStepSync('名前順に並ぶ', () => {
      expect(skipped).toStrictEqual([
        path.join('pages', 'alpha'),
        path.join('pages', 'mid'),
        path.join('pages', 'zeta'),
      ])
    })
  })
})

describe('SlideCreateRuntimeError', () => {
  it('reason の値を、name や message とは別に取得できる', async () => {
    await explains('`SlideCreateRuntimeError` のテストです。`reason` に `copy-failed` を指定して作成した場合に、`reason` がその値になり、`message` と `name` は別の値のままになることを確認します。')
    const message = givenStepSync('例外の message がある', () => 'msg')
    const error = whenStepSync('reason に copy-failed を指定して例外を作る', () => new SlideCreateRuntimeError(message, 'copy-failed'))
    thenStepSync('reason が copy-failed で、message と name は別の値のままになる', () => {
      expect(error.reason).toBe('copy-failed')
      expect(error.message).toBe('msg')
      expect(error.name).toBe('SlideCreateRuntimeError')
    })
  })
})
