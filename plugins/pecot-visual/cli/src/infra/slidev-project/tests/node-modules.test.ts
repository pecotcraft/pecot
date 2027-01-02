/**
@module-tag component-integration
*/
// linkNodeModules の張り方を固定する。
// Slidev のプロジェクトの node_modules は実ディレクトリで、項目ごとに依存ルートかテーマの置き場へ相対 symlink を張る。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { compareStrings } from '../../../domain/_shared/compare-strings.js'
import { SlideCreateRuntimeError } from '../../../domain/slidev-project/errors.js'
import { isNodeModulesLinkCurrent, linkNodeModules } from '../fs.js'
import { seedDependencyRoot, writeFakePackage } from '../../../../tests/_helpers/dependency-probes.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_SYNC')

const temporaryRoot = useTemporaryDirectory('pecotv-node-modules-', { resolveRealPath: true })

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

/**
依存ルートを作る。probe に加えて、`.bin`、`@scope/pkg`、張ってはならない `.pnpm` と `.modules.yaml` を足す。
*/
function seedFullDependencyRoot(root: string): string {
  const nodeModules = seedDependencyRoot(root, ['plain-pkg', '@scope/pkg'])
  mkdirSync(path.join(nodeModules, '.bin'), { recursive: true })
  writeFileSync(path.join(nodeModules, '.bin', 'slidev'), '#!/bin/sh\n')
  mkdirSync(path.join(nodeModules, '.pnpm'), { recursive: true })
  writeFileSync(path.join(nodeModules, '.modules.yaml'), 'layoutVersion: 5\n')
  mkdirSync(path.join(nodeModules, '.vite'), { recursive: true })
  return nodeModules
}

function makeProject(name: string): string {
  const project = temporaryRoot(name)
  mkdirSync(project, { recursive: true })
  return project
}

function makeThemeDirectory(name: string): string {
  const directory = temporaryRoot('store', name, 'package')
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name }))
  return directory
}

function readLinkMark(project: string): unknown {
  return JSON.parse(readFileSync(path.join(project, 'node_modules', '.pecotv-link.json'), 'utf8'))
}

function listNames(directory: string): readonly string[] {
  return readdirSync(directory).toSorted(compareStrings)
}

describe('linkNodeModules (依存ルートの項目)', () => {
  it('node_modules を実ディレクトリにし、各項目を物理パスへ解決する相対 symlink で張る', async () => {
    await explains('`linkNodeModules` が作成する `node_modules` のテストです。実ディレクトリになり、`plain-pkg` や `@slidev` などの各項目が、依存ルートの物理パスへ解決する相対 symlink になることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('plain-pkg・@slidev・dom-to-pptx を持つ依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('空の Slidev のプロジェクトがある', () => makeProject('talk'))

    const result = await whenStep('依存ルートから node_modules を張る', async () => await linkNodeModules(project, pluginRoot, []))

    const nodeModules = path.join(project, 'node_modules')
    thenStepSync('node_modules が symlink でなく実ディレクトリになる', () => {
      const info = lstatSync(nodeModules)
      expect(info.isDirectory()).toBe(true)
      expect(info.isSymbolicLink()).toBe(false)
    })
    thenStepSync('各項目が依存ルートへ解決する相対 symlink になる', () => {
      for (const name of ['plain-pkg', '@slidev', 'dom-to-pptx']) {
        const link = path.join(nodeModules, name)
        const target = readlinkSync(link)
        expect(lstatSync(link).isSymbolicLink()).toBe(true)
        expect(path.isAbsolute(target)).toBe(false)
        expect(realpathSync(link)).toBe(realpathSync(path.join(dependencyNodeModules, name)))
      }
    })
    thenStepSync('張り先が依存ルートの node_modules になっている', () => {
      expect(result.nodeModulesTarget).toBe(dependencyNodeModules)
    })
  })

  it('.bin と @scope は 1 本の symlink で張る', async () => {
    await explains('`.bin` と `@scope` の張り方のテストです。どちらも配下を個別に張らず、依存ルートの同名の項目を指す 1 本の symlink になることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('.bin と @scope を持つ依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('空の Slidev のプロジェクトがある', () => makeProject('talk'))

    await whenStep('.bin と @scope を含めて張る', async () => await linkNodeModules(project, pluginRoot, []))

    const bin = path.join(project, 'node_modules', '.bin')
    const scope = path.join(project, 'node_modules', '@scope')
    thenStepSync('.bin と @scope が 1 本の symlink になる', () => {
      expect(lstatSync(bin).isSymbolicLink()).toBe(true)
      expect(lstatSync(scope).isSymbolicLink()).toBe(true)
      expect(realpathSync(bin)).toBe(path.join(dependencyNodeModules, '.bin'))
      expect(realpathSync(scope)).toBe(path.join(dependencyNodeModules, '@scope'))
    })
  })

  it('依存ルートに .bin 以外のドットで始まる項目が存在する場合は、それらを張らない', async () => {
    await explains('`.pnpm`、`.modules.yaml`、`.vite` が依存ルートに存在する場合のテストです。`node_modules` には `.bin` と印のファイルだけが残り、張った項目の数に印のファイルを含めないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('.pnpm・.modules.yaml・.vite を含む依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('空の Slidev のプロジェクトがある', () => makeProject('talk'))

    const result = await whenStep('ドットで始まる項目を含む依存ルートから張る', async () => await linkNodeModules(project, pluginRoot, []))

    const names = whenStepSync('node_modules の項目名を求める', () => listNames(path.join(project, 'node_modules')))
    thenStepSync('除外した項目は張られず、張った項目だけが残っている', () => {
      expect(names).not.toContain('.pnpm')
      expect(names).not.toContain('.modules.yaml')
      expect(names).not.toContain('.vite')
      expect(names).toStrictEqual([
        '.bin',
        '.pecotv-link.json',
        '@scope',
        '@slidev',
        'dom-to-pptx',
        'plain-pkg',
      ])
    })
    thenStepSync('張った項目の数が 5 になっている', () => {
      // 数えるのは張った項目だけで、印のファイルは含めない。
      expect(result.entries).toBe(5)
    })
  })

  it('依存ルートが runtime/current の symlink の場合は、current を経由する symlink を張る', async () => {
    await explains('依存ルートが `runtime/current` の symlink である場合のテストです。張った symlink が世代名を含まず `current` を経由し、現在の世代へ解決することを確認します。')
    const dataDirectory = temporaryRoot('data')
    const runtimeDirectory = path.join(dataDirectory, 'runtime')
    const generation = path.join(runtimeDirectory, 'deps0-src0')
    const currentLink = path.join(runtimeDirectory, 'current')
    givenStepSync('current が世代を指す依存ルートがある', () => {
      seedFullDependencyRoot(generation)
      symlinkSync('deps0-src0', currentLink, 'dir')
    })
    const project = givenStepSync('current 用の Slidev のプロジェクトがある', () => makeProject('talk-current'))

    const result = await whenStep('current を依存ルートにして node_modules を張る', async () => await linkNodeModules(project, currentLink, []))

    const link = path.join(project, 'node_modules', '@slidev')
    thenStepSync('張り先と symlink が current を経由する', () => {
      expect(result.nodeModulesTarget).toBe(path.join(runtimeDirectory, 'current', 'node_modules'))
      const target = readlinkSync(link)
      expect(path.isAbsolute(target)).toBe(false)
      expect(target).toContain('current')
      expect(target).not.toContain('deps0-src0')
      expect(realpathSync(link)).toBe(path.join(generation, 'node_modules', '@slidev'))
    })
  })

  it('依存ルートが runtime/current の symlink で、current が別の世代へ向き直って旧世代を削除された場合は、張った symlink が新しい世代へ解決する', async () => {
    await explains('依存ルートが `runtime/current` の symlink である場合のテストです。`current` が別の世代へ向き直って旧世代が削除されても、張った symlink が切れず、新しい世代へ解決することを確認します。')
    const dataDirectory = temporaryRoot('data')
    const runtimeDirectory = path.join(dataDirectory, 'runtime')
    const generation = path.join(runtimeDirectory, 'deps0-src0')
    const currentLink = path.join(runtimeDirectory, 'current')
    const nextGeneration = path.join(runtimeDirectory, 'deps0-src1')
    const link = await givenStep('current を経由して node_modules を張った Slidev のプロジェクトがある', async () => {
      seedFullDependencyRoot(generation)
      symlinkSync('deps0-src0', currentLink, 'dir')
      const project = makeProject('talk-current')
      await linkNodeModules(project, currentLink, [])
      return path.join(project, 'node_modules', '@slidev')
    })

    // current が別世代へ向き直り、旧世代が消えても、同じ symlink のまま新世代を指す。
    whenStepSync('current を別の世代へ向け直し、旧世代を削除する', () => {
      seedFullDependencyRoot(nextGeneration)
      rmSync(currentLink)
      symlinkSync('deps0-src1', currentLink, 'dir')
      rmSync(generation, { recursive: true, force: true })
    })
    thenStepSync('symlink が新世代を指す', () => {
      expect(realpathSync(link)).toBe(path.join(nextGeneration, 'node_modules', '@slidev'))
    })
  })

  it('projectDirectory が symlink 経由のパスの場合も、物理パスを基準に相対パスを作成する', async () => {
    await explains('`projectDirectory` が symlink 経由のパスで渡された場合のテストです。張った symlink の相対パスが物理パスを基準に作られ、依存ルートの項目へ解決することを確認します。')
    const physicalRoot = temporaryRoot('physical')
    const pluginRoot = path.join(physicalRoot, 'plugin')
    const physicalProject = path.join(physicalRoot, 'deep', 'talk')
    const aliasProject = temporaryRoot('alias-talk')
    const dependencyNodeModules = givenStepSync('依存ルートと、symlink 経由の Slidev のプロジェクトがある', () => {
      const nodeModules = seedFullDependencyRoot(pluginRoot)
      mkdirSync(physicalProject, { recursive: true })
      symlinkSync(physicalProject, aliasProject, 'dir')
      return nodeModules
    })

    await whenStep('symlink 経由のパスで node_modules を張る', async () => {
      await linkNodeModules(aliasProject, pluginRoot, [])
    })

    const link = path.join(physicalProject, 'node_modules', 'plain-pkg')
    thenStepSync('相対パスが依存ルートの項目へ解決する', () => {
      expect(path.resolve(path.dirname(link), readlinkSync(link))).toBe(path.join(dependencyNodeModules, 'plain-pkg'))
    })
  })
})

describe('linkNodeModules (依存ルートの解決)', () => {
  it('plugin-root に node_modules が存在しない場合は、永続層の依存ルートへ張る', async () => {
    await explains('単体配布の plugin-root に `node_modules` が存在しない場合のテストです。環境変数 `CLAUDE_PLUGIN_DATA` 配下の依存ルートが張り先に選ばれ、その項目へ解決することを確認します。')
    const pluginRoot = temporaryRoot('dist-pkg')
    const data = temporaryRoot('data')
    const runtimeNodeModules = givenStepSync('node_modules の無い plugin-root と、永続層の依存ルートがある', () => {
      mkdirSync(pluginRoot, { recursive: true })
      const nodeModules = seedFullDependencyRoot(path.join(data, 'mcp-dist'))
      vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
      return nodeModules
    })
    const project = givenStepSync('単体配布用の Slidev のプロジェクトがある', () => makeProject('talk-dist'))

    const result = await whenStep('永続層の依存ルートへ張る', async () => await linkNodeModules(project, pluginRoot, []))

    const link = path.join(project, 'node_modules', 'plain-pkg')
    thenStepSync('永続層の依存ルートへ張った', () => {
      expect(result.nodeModulesTarget).toBe(runtimeNodeModules)
      expect(path.isAbsolute(readlinkSync(link))).toBe(false)
      expect(realpathSync(link)).toBe(path.join(runtimeNodeModules, 'plain-pkg'))
    })
  })

  it('node_modules が存在しても実行時の依存を解決できない場合は、永続層の依存ルートへ張る', async () => {
    await explains('plugin-root に空の `node_modules` が存在し、実行時の依存を解決できない場合のテストです。`CLAUDE_PLUGIN_DATA` 配下の依存ルートが張り先に選ばれることを確認します。')
    const pluginRoot = temporaryRoot('shallow-pkg')
    const data = temporaryRoot('data-shallow')
    const runtimeNodeModules = givenStepSync('空の node_modules を持つ plugin-root と、永続層の依存ルートがある', () => {
      mkdirSync(path.join(pluginRoot, 'node_modules'), { recursive: true })
      const nodeModules = seedFullDependencyRoot(path.join(data, 'mcp-dist'))
      vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
      return nodeModules
    })
    const project = givenStepSync('依存が浅い場合用の Slidev のプロジェクトがある', () => makeProject('talk-shallow'))

    const result = await whenStep('空の node_modules を持つ plugin-root から張る', async () => await linkNodeModules(project, pluginRoot, []))

    thenStepSync('永続層の依存ルートへ張った', () => {
      expect(result.nodeModulesTarget).toBe(runtimeNodeModules)
      expect(realpathSync(path.join(project, 'node_modules', 'plain-pkg'))).toBe(path.join(runtimeNodeModules, 'plain-pkg'))
    })
  })

  it('どの依存ルートにも node_modules が存在しない場合は、symlink-failed で中止し、Slidev のプロジェクトを変更しない', async () => {
    await explains('依存ルートがどこにも存在しない場合のテストです。理由 `symlink-failed` の `SlideCreateRuntimeError` が発生し、既存の `node_modules` の内容が変更されないことを確認します。')
    const pluginRoot = temporaryRoot('no-deps')
    const project = givenStepSync('依存ルートの無い環境と、既存の node_modules を持つ Slidev のプロジェクトがある', () => {
      mkdirSync(pluginRoot, { recursive: true })
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
      const directory = makeProject('talk-nodeps')
      mkdirSync(path.join(directory, 'node_modules', 'keep'), { recursive: true })
      return directory
    })

    const rejected = await whenStep('依存ルートの無い環境で node_modules を張る', async () => await rejectionOf(linkNodeModules(project, pluginRoot, [])))

    thenStepSync('symlink-failed で中止し、node_modules の中身が変わらない', () => {
      expect(rejected).toBeInstanceOf(SlideCreateRuntimeError)
      expect(rejected).toMatchObject({ reason: 'symlink-failed' })
      expect(listNames(path.join(project, 'node_modules'))).toStrictEqual(['keep'])
    })
  })
})

describe('linkNodeModules (張り直し)', () => {
  it('旧形の symlink 1 本の場合は、実ディレクトリに置き換え、依存ルートを削除しない', async () => {
    await explains('`node_modules` が依存ルートへの symlink 1 本である旧形のテストです。実ディレクトリへ置き換わり、依存ルートの中身が張る前と同じままであることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('@scope/pkg を含む依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const before = whenStepSync('依存ルートの項目名を控える', () => listNames(dependencyNodeModules))
    const project = whenStepSync('node_modules が依存ルートへの symlink 1 本の Slidev のプロジェクトを用意する', () => {
      const directory = makeProject('talk')
      symlinkSync(path.relative(directory, dependencyNodeModules), path.join(directory, 'node_modules'), 'dir')
      return directory
    })

    await whenStep('旧形の node_modules を張り直す', async () => await linkNodeModules(project, pluginRoot, []))

    thenStepSync('node_modules が実ディレクトリになった', () => {
      expect(lstatSync(path.join(project, 'node_modules')).isSymbolicLink()).toBe(false)
      expect(lstatSync(path.join(project, 'node_modules')).isDirectory()).toBe(true)
    })
    thenStepSync('依存ルートの中身が変わらない', () => {
      expect(listNames(dependencyNodeModules)).toStrictEqual(before)
      expect(listNames(path.join(dependencyNodeModules, '@scope'))).toStrictEqual(['pkg'])
    })
  })

  it('存在しない場所を指す絶対パスの symlink の場合も、張り直す', async () => {
    await explains('`node_modules` が存在しない場所を指す絶対パスの symlink である場合のテストです。実ディレクトリに置き換わり、各項目が相対 symlink で張られることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('張り直し用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('存在しない場所を指す絶対パスの symlink を node_modules に持つ Slidev のプロジェクトがある', () => {
      const directory = makeProject('talk')
      symlinkSync('/abs/wrong', path.join(directory, 'node_modules'), 'dir')
      return directory
    })

    await whenStep('指す先の無い symlink の上から張り直す', async () => await linkNodeModules(project, pluginRoot, []))

    thenStepSync('実ディレクトリと相対 symlink になった', () => {
      expect(lstatSync(path.join(project, 'node_modules')).isDirectory()).toBe(true)
      expect(readlinkSync(path.join(project, 'node_modules', 'plain-pkg')).startsWith('/')).toBe(false)
    })
  })

  it('実ディレクトリの中身を破棄して作り直し、2 回続けて実行しても同じ結果になる', async () => {
    await explains('`node_modules` が古い項目を含む実ディレクトリになる場合のテストです。古い項目が残らず、2 回続けて実行しても一覧が一致し、依存ルートの項目が残ることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('plain-pkg を含む依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('古い項目を持つ node_modules の Slidev のプロジェクトがある', () => {
      const directory = makeProject('talk')
      mkdirSync(path.join(directory, 'node_modules', 'stale'), { recursive: true })
      writeFileSync(path.join(directory, 'node_modules', 'stale', 'index.js'), '')
      return directory
    })

    const lists = await whenStep('node_modules を 2 回続けて張り、その都度項目名を求める', async () => {
      await linkNodeModules(project, pluginRoot, [])
      const first = listNames(path.join(project, 'node_modules'))
      await linkNodeModules(project, pluginRoot, [])
      const second = listNames(path.join(project, 'node_modules'))
      return { first, second }
    })

    thenStepSync('古い項目が残らず、2 回の結果が一致する', () => {
      expect(lists.first).not.toContain('stale')
      expect(lists.second).toStrictEqual(lists.first)
      expect(listNames(dependencyNodeModules)).toContain('plain-pkg')
    })
  })

  it('張り直しのとき、実ディレクトリの中の symlink の先にある依存ルートの中身を削除しない', async () => {
    await explains('張り直しを 2 回続けて実行する場合のテストです。symlink の先にある依存ルートのファイルとディレクトリが、削除されずに残ることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('ファイルを含む依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('張り直し用の Slidev のプロジェクトがある', () => makeProject('talk'))

    await whenStep('node_modules を 2 回続けて張る', async () => {
      await linkNodeModules(project, pluginRoot, [])
      await linkNodeModules(project, pluginRoot, [])
    })

    thenStepSync('依存ルートのファイルとディレクトリが残る', () => {
      expect(readFileSync(path.join(dependencyNodeModules, 'plain-pkg', 'index.js'), 'utf8')).toBe('')
      expect(listNames(path.join(dependencyNodeModules, '@slidev'))).toContain('cli')
    })
  })
})

describe('linkNodeModules (入れ替え)', () => {
  it('テーマの directory が存在せず中断した場合は、既存の node_modules を残す', async () => {
    await explains('テーマの `directory` が存在せず、張る処理が例外で中断する場合のテストです。既存の `node_modules` の内容が変わらず、`talk` に組み立て中のディレクトリが残らないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('中断の確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('既存の node_modules を持つ Slidev のプロジェクトがある', () => {
      const directory = makeProject('talk')
      mkdirSync(path.join(directory, 'node_modules', 'keep'), { recursive: true })
      return directory
    })

    const rejected = await whenStep('存在しない directory のテーマを指定して node_modules を張る', async () => await rejectionOf(linkNodeModules(project, pluginRoot, [{ name: 'theme-x', directory: temporaryRoot('missing-theme') }])))

    thenStepSync('例外が発生し、既存の node_modules が変わらない', () => {
      expect(rejected).toBeInstanceOf(Error)
      expect(listNames(path.join(project, 'node_modules'))).toStrictEqual(['keep'])
      expect(listNames(project)).toStrictEqual(['node_modules'])
    })
  })

  it('組み立ての途中で symlink の作成が失敗した場合は、組み立て中のものを削除し、既存を残す', async () => {
    await explains('テーマ名がファイルの項目の配下になり、組み立て中の作成が失敗する場合のテストです。組み立て中のディレクトリが削除され、既存の `node_modules` が変わらないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const { project, directory } = givenStepSync('ファイルの項目を持つ依存ルートと、既存の node_modules を持つ Slidev のプロジェクトがある', () => {
      const dependencyNodeModules = seedFullDependencyRoot(pluginRoot)
      writeFileSync(path.join(dependencyNodeModules, 'single-file'), '')
      const projectDirectory = makeProject('talk')
      mkdirSync(path.join(projectDirectory, 'node_modules', 'keep'), { recursive: true })
      // テーマ名がファイルの項目の配下になると、組み立て中の mkdir が失敗する。
      return { project: projectDirectory, directory: makeThemeDirectory('theme-a') }
    })

    const rejected = await whenStep('ファイルの項目の配下になるテーマ名で node_modules を張る', async () => await rejectionOf(linkNodeModules(project, pluginRoot, [{ name: 'single-file/inner', directory }])))

    thenStepSync('例外が発生し、組み立て中のものは残らず、既存は変わらない', () => {
      expect(rejected).toBeInstanceOf(Error)
      expect(listNames(path.join(project, 'node_modules'))).toStrictEqual(['keep'])
      expect(listNames(project)).toStrictEqual(['node_modules'])
    })
  })

  it('前回の異常終了で残った組み立て中と入れ替え前のディレクトリを、次の張り直しで削除する', async () => {
    await explains('`node_modules.tmp-` と `node_modules.old-` で始まる名前が前回の異常終了で残っている場合のテストです。次の張り直しで削除され、`talk` に `node_modules` だけが残ることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('残り物の確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('前回の異常終了で残ったディレクトリを持つ Slidev のプロジェクトがある', () => {
      const directory = makeProject('talk')
      mkdirSync(path.join(directory, 'node_modules.tmp-abc123', 'half'), { recursive: true })
      mkdirSync(path.join(directory, 'node_modules.old-def456', 'stale'), { recursive: true })
      symlinkSync(pluginRoot, path.join(directory, 'node_modules.old-ghi789'), 'dir')
      return directory
    })

    await whenStep('残り物のある Slidev のプロジェクトに張り直す', async () => await linkNodeModules(project, pluginRoot, []))

    thenStepSync('残りが削除され、依存ルートが残る', () => {
      expect(listNames(project)).toStrictEqual(['node_modules'])
      expect(listNames(pluginRoot)).toContain('node_modules')
    })
  })

  it('張り終えた後の node_modules は、最終の位置を基準に解決する相対 symlink となる', async () => {
    await explains('組み立て用の一時ディレクトリから入れ替えた後の、symlink のテストです。相対パスに `node_modules.tmp-` が含まれず、最終の位置を基準に依存ルートの項目へ解決することを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('@scope/pkg を持つ依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('入れ替え後の確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('@scope/theme の置き場がある', () => makeThemeDirectory('theme-s'))

    await whenStep('入れ替えまで含めて node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: '@scope/theme', directory }])
    })

    const link = path.join(project, 'node_modules', '@scope', 'pkg')
    thenStepSync('相対 symlink が最終の位置を基準に解決する', () => {
      expect(readlinkSync(link)).not.toContain('node_modules.tmp-')
      expect(path.resolve(path.dirname(link), readlinkSync(link))).toBe(path.join(dependencyNodeModules, '@scope', 'pkg'))
    })
  })
})

describe('linkNodeModules (テーマ)', () => {
  it('テーマ名の項目を、テーマの置き場への相対 symlink で張る', async () => {
    await explains('テーマを 1 つ指定した場合のテストです。テーマ名の項目が置き場への相対 symlink になり、その中の `package.json` を読み出せることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('テーマ確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('テーマを張る Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('theme-a の置き場がある', () => makeThemeDirectory('theme-a'))

    await whenStep('theme-a を指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: 'theme-a', directory }])
    })

    const link = path.join(project, 'node_modules', 'theme-a')
    thenStepSync('テーマの項目が置き場への相対 symlink になる', () => {
      expect(lstatSync(link).isSymbolicLink()).toBe(true)
      expect(path.isAbsolute(readlinkSync(link))).toBe(false)
      expect(realpathSync(link)).toBe(directory)
    })
    thenStepSync('テーマの package.json の内容が、書き込んだ内容と一致している', () => {
      const content = readFileSync(path.join(link, 'package.json'), 'utf8')
      expect(content).toBe(JSON.stringify({ name: 'theme-a' }))
    })
  })

  it('依存ルートと同名のテーマを指定した場合は、テーマを優先し、依存ルートを変更しない', async () => {
    await explains('依存ルートの `plain-pkg` と同じ名前のテーマを指定した場合のテストです。`node_modules` の項目はテーマの置き場へ解決し、依存ルートの `package.json` は変更されないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('plain-pkg を持つ依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('同名テーマ用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('依存ルートと同名のテーマの置き場がある', () => makeThemeDirectory('plain-pkg'))

    await whenStep('同名のテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: 'plain-pkg', directory }])
    })

    thenStepSync('項目がテーマの置き場へ解決し、依存ルートの package.json が変わらない', () => {
      expect(realpathSync(path.join(project, 'node_modules', 'plain-pkg'))).toBe(directory)
      const original: unknown = JSON.parse(readFileSync(path.join(dependencyNodeModules, 'plain-pkg', 'package.json'), 'utf8'))
      expect(original).toMatchObject({ name: 'plain-pkg', version: '1.0.0' })
    })
  })

  it('scope 付きのテーマ名の場合は、その scope だけを実ディレクトリにして、配下を 1 本ずつ張る', async () => {
    await explains('`@scope/theme` のような scope 付きのテーマ名を指定した場合のテストです。`@scope` が実ディレクトリになり、`theme` と依存ルートの `pkg` や `other` が並び、依存ルート側には `theme` が追加されないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('同じ scope の別のパッケージを持つ依存ルートがある', () => {
      const nodeModules = seedFullDependencyRoot(pluginRoot)
      writeFakePackage(pluginRoot, '@scope/other')
      return nodeModules
    })
    const project = givenStepSync('scope 付きテーマ用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('@scope/theme の置き場がある', () => makeThemeDirectory('theme-scoped'))

    await whenStep('scope 付きのテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: '@scope/theme', directory }])
    })

    const scope = path.join(project, 'node_modules', '@scope')
    thenStepSync('scope が実ディレクトリで、配下を 1 本ずつ張った', () => {
      expect(lstatSync(scope).isDirectory()).toBe(true)
      expect(lstatSync(scope).isSymbolicLink()).toBe(false)
      expect(listNames(scope)).toStrictEqual(['other', 'pkg', 'theme'])
      expect(realpathSync(path.join(scope, 'theme'))).toBe(directory)
      expect(lstatSync(path.join(scope, 'pkg')).isSymbolicLink()).toBe(true)
      expect(realpathSync(path.join(scope, 'pkg'))).toBe(path.join(dependencyNodeModules, '@scope', 'pkg'))
      expect(realpathSync(path.join(scope, 'other'))).toBe(path.join(dependencyNodeModules, '@scope', 'other'))
    })
    thenStepSync('依存ルートの scope が変わらない', () => {
      // 依存ルートの @scope には theme を足さない。
      expect(listNames(path.join(dependencyNodeModules, '@scope'))).toStrictEqual(['other', 'pkg'])
    })
  })

  it('依存ルートに存在しない scope のテーマ名の場合も、scope を作成して張る', async () => {
    await explains('依存ルートに存在しない `@fresh` の scope でテーマ名を指定した場合のテストです。`@fresh` が実ディレクトリとして作成され、配下にテーマだけが張られることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('@fresh を持たない依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('新しい scope 用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('@fresh/theme の置き場がある', () => makeThemeDirectory('theme-fresh'))

    await whenStep('依存ルートに無い scope のテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: '@fresh/theme', directory }])
    })

    const scope = path.join(project, 'node_modules', '@fresh')
    thenStepSync('scope が作成され、配下にテーマだけが張られた', () => {
      expect(lstatSync(scope).isDirectory()).toBe(true)
      expect(listNames(scope)).toStrictEqual(['theme'])
      expect(realpathSync(path.join(scope, 'theme'))).toBe(directory)
    })
  })

  it('同じ scope のテーマが 2 つ指定された場合も、どちらも張る', async () => {
    await explains('`@scope/one` と `@scope/two` の 2 つのテーマを指定した場合のテストです。依存ルートの `pkg` を含めて 3 項目が並び、各テーマがそれぞれの置き場へ解決することを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('@scope/pkg を持つ依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('2 つのテーマを張る Slidev のプロジェクトがある', () => makeProject('talk'))
    const { first, second } = givenStepSync('2 つのテーマの置き場がある', () => ({ first: makeThemeDirectory('theme-one'), second: makeThemeDirectory('theme-two') }))

    await whenStep('同じ scope の 2 つのテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [
        { name: '@scope/one', directory: first },
        { name: '@scope/two', directory: second },
      ])
    })

    const scope = path.join(project, 'node_modules', '@scope')
    thenStepSync('3 項目が並び、各テーマが置き場へ解決する', () => {
      expect(listNames(scope)).toStrictEqual(['one', 'pkg', 'two'])
      expect(realpathSync(path.join(scope, 'one'))).toBe(first)
      expect(realpathSync(path.join(scope, 'two'))).toBe(second)
    })
  })

  it('テーマの置き場が symlink 経由のパスの場合も、物理パスへ張る', async () => {
    await explains('テーマの `directory` が symlink 経由のパスで渡された場合のテストです。張った symlink の相対パスが、テーマの物理パスへ解決することを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('別名テーマ用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('別名テーマ用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('テーマの置き場と、その symlink がある', () => {
      const themeDirectory = makeThemeDirectory('theme-real')
      symlinkSync(themeDirectory, temporaryRoot('alias-theme'), 'dir')
      return themeDirectory
    })
    const alias = temporaryRoot('alias-theme')

    await whenStep('symlink 経由の置き場でテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: 'theme-real', directory: alias }])
    })

    const link = path.join(project, 'node_modules', 'theme-real')
    thenStepSync('相対パスがテーマの物理パスへ解決する', () => {
      expect(path.resolve(path.dirname(link), readlinkSync(link))).toBe(directory)
    })
  })
})

describe('linkNodeModules (.pecotv-link.json)', () => {
  it('current ではない依存ルートの場合は、印に物理パスとテーマの name と directory を書く', async () => {
    await explains('`.pecotv-link.json` の内容のテストです。`current` ではない依存ルートは種別 `path` の物理パスで、テーマは `name` と `directory` の組で記録されることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('印の確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('印の確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('theme-a の置き場がある', () => makeThemeDirectory('theme-a'))

    await whenStep('theme-a を指定して印を書かせる', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: 'theme-a', directory }])
    })

    const mark: unknown = whenStepSync('印のファイルを読む', () => readLinkMark(project))
    thenStepSync('印に、依存ルートとテーマの名前・ディレクトリが記録されている', () => {
      expect(mark).toStrictEqual({
        runtime: { kind: 'path', value: dependencyNodeModules },
        themes: [{ name: 'theme-a', directory }],
      })
    })
  })

  it('依存ルートが current の場合は、印に世代名を書く', async () => {
    await explains('依存ルートが `current` の symlink である場合の `.pecotv-link.json` のテストです。種別 `generation` で世代名 `deps0-src0` が記録されることを確認します。')
    const runtimeDirectory = temporaryRoot('data', 'runtime')
    const currentLink = path.join(runtimeDirectory, 'current')
    givenStepSync('current が世代を指す依存ルートがある', () => {
      seedFullDependencyRoot(path.join(runtimeDirectory, 'deps0-src0'))
      symlinkSync('deps0-src0', currentLink, 'dir')
    })
    const project = givenStepSync('世代の印を書く Slidev のプロジェクトがある', () => makeProject('talk-current'))

    await whenStep('current から印を書かせる', async () => {
      await linkNodeModules(project, currentLink, [])
    })

    const mark = whenStepSync('印のファイルを読む', () => readLinkMark(project))
    thenStepSync('印に世代名が書かれた', () => {
      expect(mark).toStrictEqual({ runtime: { kind: 'generation', value: 'deps0-src0' }, themes: [] })
    })
  })
})

describe('isNodeModulesLinkCurrent (印との比較)', () => {
  it('印の依存ルートとテーマが現在の値と一致する場合は、true を返す', async () => {
    await explains('`isNodeModulesLinkCurrent` のテストです。張った直後に同じ依存ルートとテーマで呼び出した場合に、`true` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('一致確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('一致確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('theme-a の置き場がある', () => makeThemeDirectory('theme-a'))
    const themes = [{ name: 'theme-a', directory }]
    await whenStep('theme-a を張って印を書く', async () => {
      await linkNodeModules(project, pluginRoot, themes)
    })

    const isCurrent = await whenStep('印が現在の値と一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, themes))

    thenStepSync('印が一致と判定される', () => {
      expect(isCurrent).toBe(true)
    })
  })

  it('テーマの directory が symlink 経由の別名でも、実体が同じ場合は、true を返す', async () => {
    await explains('テーマの `directory` を symlink 経由の別名で渡した場合のテストです。物理パスが印と一致するため、`true` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('別名の一致確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('別名の一致確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const directory = givenStepSync('theme-a の置き場がある', () => makeThemeDirectory('theme-a'))
    const alias = temporaryRoot('alias')
    givenStepSync('置き場への symlink がある', () => {
      symlinkSync(directory, alias, 'dir')
    })
    await whenStep('実体のパスで theme-a を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: 'theme-a', directory }])
    })

    const isCurrent = await whenStep('別名の directory で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, [{ name: 'theme-a', directory: alias }]))

    thenStepSync('別名でも一致と判定される', () => {
      expect(isCurrent).toBe(true)
    })
  })

  it('テーマの directory が変わった場合は、false を返す', async () => {
    await explains('張った後にテーマの `directory` を別の場所へ変えて呼び出した場合のテストです。印と一致しないため、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('置き場の変更確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('置き場の変更確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    await whenStep('元の置き場で theme-a を張る', async () => {
      await linkNodeModules(project, pluginRoot, [{ name: 'theme-a', directory: makeThemeDirectory('theme-a') }])
    })
    const other = temporaryRoot('store', 'other', 'package')
    whenStepSync('別の置き場を用意する', () => {
      mkdirSync(other, { recursive: true })
    })

    const isCurrent = await whenStep('別の directory で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, [{ name: 'theme-a', directory: other }]))

    thenStepSync('置き場の変更が検出される', () => {
      expect(isCurrent).toBe(false)
    })
  })

  it('テーマの数が印と異なる場合は、false を返す', async () => {
    await explains('テーマなしで張った後に、テーマを 1 つ指定して呼び出した場合のテストです。印のテーマの数と異なるため、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('テーマ数の確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('テーマ数の確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    await whenStep('テーマ無しで node_modules を張る', async () => await linkNodeModules(project, pluginRoot, []))

    const isCurrent = await whenStep('テーマを 1 つ指定して印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, [{ name: 'theme-a', directory: makeThemeDirectory('theme-a') }]))

    thenStepSync('テーマ数の違いが検出される', () => {
      expect(isCurrent).toBe(false)
    })
  })

  it('依存ルートの世代が変わらない場合は、true を返す', async () => {
    await explains('依存ルートの `current` が同じ世代を指す場合のテストです。張った時と同じ依存ルートで印が一致するかを調べた場合に、`true` を返すことを確認します。')
    const runtimeDirectory = temporaryRoot('data', 'runtime')
    const currentLink = path.join(runtimeDirectory, 'current')
    givenStepSync('current が世代を指す依存ルートがある', () => {
      seedFullDependencyRoot(path.join(runtimeDirectory, 'deps0-src0'))
      symlinkSync('deps0-src0', currentLink, 'dir')
    })
    const project = await givenStep('current を依存ルートにして node_modules を張った Slidev のプロジェクトがある', async () => {
      const directory = makeProject('talk')
      await linkNodeModules(directory, currentLink, [])
      return directory
    })
    const isSame = await whenStep('同じ依存ルートで印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, currentLink, []))
    thenStepSync('同じ世代では一致と判定される', () => {
      expect(isSame).toBe(true)
    })
  })

  it('依存ルートの世代が変わった場合は、false を返す', async () => {
    await explains('依存ルートの `current` が別の世代を指す場合のテストです。張った時と別の世代の依存ルートで印が一致するかを調べた場合に、`false` を返すことを確認します。')
    const runtimeDirectory = temporaryRoot('data', 'runtime')
    const currentLink = path.join(runtimeDirectory, 'current')
    // current が別世代を指す、もう 1 つの置き場。同じ current の向き直しは、解決のキャッシュに阻まれて再現できない。
    const nextRuntimeDirectory = temporaryRoot('next-data', 'runtime')
    const nextCurrentLink = path.join(nextRuntimeDirectory, 'current')
    givenStepSync('current が別々の世代を指す 2 つの依存ルートがある', () => {
      seedFullDependencyRoot(path.join(runtimeDirectory, 'deps0-src0'))
      symlinkSync('deps0-src0', currentLink, 'dir')
      seedFullDependencyRoot(path.join(nextRuntimeDirectory, 'deps0-src1'))
      symlinkSync('deps0-src1', nextCurrentLink, 'dir')
    })
    const project = await givenStep('current を依存ルートにして node_modules を張った Slidev のプロジェクトがある', async () => {
      const directory = makeProject('talk')
      await linkNodeModules(directory, currentLink, [])
      return directory
    })

    const isChanged = await whenStep('別の世代の依存ルートで印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, nextCurrentLink, []))

    thenStepSync('別の世代では不一致と判定される', () => {
      expect(isChanged).toBe(false)
    })
  })

  it('印のファイルが存在しない旧形の symlink 1 本の場合は、false を返す', async () => {
    await explains('`node_modules` が依存ルートへの symlink 1 本で、印のファイルが存在しない旧形のテストです。`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = givenStepSync('旧形確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('node_modules が依存ルートへの symlink 1 本の Slidev のプロジェクトがある', () => {
      const directory = makeProject('talk')
      symlinkSync(dependencyNodeModules, path.join(directory, 'node_modules'), 'dir')
      return directory
    })

    const isCurrent = await whenStep('印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, []))

    thenStepSync('旧形が不一致と判定される', () => {
      expect(isCurrent).toBe(false)
    })
  })

  it('node_modules が存在しない場合は、false を返す', async () => {
    await explains('`node_modules` が存在しない場合のテストです。印が一致するかを調べた場合に、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('欠けの確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('node_modules の無い Slidev のプロジェクトがある', () => makeProject('talk'))
    const isMissing = await whenStep('node_modules が無い状態で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, []))
    thenStepSync('node_modules が無いと不一致になる', () => {
      expect(isMissing).toBe(false)
    })
  })

  it('node_modules が存在しない場所を指す symlink の場合は、false を返す', async () => {
    await explains('`node_modules` が存在しない場所を指す symlink である場合のテストです。印が一致するかを調べた場合に、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('欠けの確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('存在しない場所を指す symlink を node_modules に持つ Slidev のプロジェクトがある', () => {
      const directory = makeProject('talk')
      symlinkSync(temporaryRoot('missing'), path.join(directory, 'node_modules'), 'dir')
      return directory
    })
    const isDangling = await whenStep('張り先が無い symlink の状態で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, []))
    thenStepSync('指す先の無い symlink でも不一致になる', () => {
      expect(isDangling).toBe(false)
    })
  })

  it('印が JSON として解析できない場合は、false を返す', async () => {
    await explains('印のファイルを不正な JSON にした場合のテストです。印が一致するかを調べた場合に、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('印の破損確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = await givenStep('印を不正な JSON にした Slidev のプロジェクトがある', async () => {
      const directory = makeProject('talk')
      await linkNodeModules(directory, pluginRoot, [])
      writeFileSync(path.join(directory, 'node_modules', '.pecotv-link.json'), '{not json')
      return directory
    })
    const isBroken = await whenStep('不正な JSON の印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, []))
    thenStepSync('不正な JSON が不一致と判定される', () => {
      expect(isBroken).toBe(false)
    })
  })

  it('印の形式が異なる場合は、false を返す', async () => {
    await explains('印の `runtime` が数値になっている場合のテストです。印が一致するかを調べた場合に、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('印の破損確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = await givenStep('印の runtime を数値にした Slidev のプロジェクトがある', async () => {
      const directory = makeProject('talk')
      await linkNodeModules(directory, pluginRoot, [])
      writeFileSync(path.join(directory, 'node_modules', '.pecotv-link.json'), JSON.stringify({ runtime: 1, themes: [] }))
      return directory
    })
    const isWrongShape = await whenStep('形式の異なる印は一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, []))
    thenStepSync('形式違いが不一致と判定される', () => {
      expect(isWrongShape).toBe(false)
    })
  })

  it('テーマの項目が node_modules から削除されている場合は、false を返す', async () => {
    await explains('張った後にテーマの symlink を削除してから呼び出した場合のテストです。印は一致していても、項目が存在しないため `false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    givenStepSync('項目削除の確認用の依存ルートがある', () => seedFullDependencyRoot(pluginRoot))
    const project = givenStepSync('項目削除の確認用の Slidev のプロジェクトがある', () => makeProject('talk'))
    const themes = [{ name: 'theme-a', directory: makeThemeDirectory('theme-a') }]
    await whenStep('テーマを指定して node_modules を張る', async () => {
      await linkNodeModules(project, pluginRoot, themes)
    })
    whenStepSync('テーマの symlink を削除する', () => {
      rmSync(path.join(project, 'node_modules', 'theme-a'))
    })

    const isCurrent = await whenStep('印が一致するか調べる', async () => await isNodeModulesLinkCurrent(project, pluginRoot, themes))

    thenStepSync('項目が無いと不一致になる', () => {
      expect(isCurrent).toBe(false)
    })
  })
})
