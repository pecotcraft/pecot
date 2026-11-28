// linkNodeModules の張り方を固定する。
// talk-dir の node_modules は実ディレクトリで、項目ごとに依存ルートかテーマの置き場へ相対 symlink を張る。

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
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { step, stepSync } from '../../../../tests/_helpers/step.js'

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

function makeTalk(name: string): string {
  const talk = temporaryRoot(name)
  mkdirSync(talk, { recursive: true })
  return talk
}

function makeThemeDirectory(name: string): string {
  const directory = temporaryRoot('store', name, 'package')
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name }))
  return directory
}

function readLinkMark(talk: string): unknown {
  return JSON.parse(readFileSync(path.join(talk, 'node_modules', '.pecotv-link.json'), 'utf8'))
}

function listNames(directory: string): readonly string[] {
  return readdirSync(directory).toSorted(compareStrings)
}

describe('linkNodeModules (依存ルートの項目)', () => {
  it('node_modules を実ディレクトリにし、各項目を物理パスへ解決する相対 symlink で張る', async () => {
    await explains('`linkNodeModules` が作成する `node_modules` のテストです。実ディレクトリになり、`plain-pkg` や `@slidev` などの各項目が、依存ルートの物理パスへ解決する相対 symlink になることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('plain-pkg・@slidev・dom-to-pptx を持つ依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('空の talk-dir を作る', () => makeTalk('talk'))

    const result = await step('依存ルートから node_modules を張る', async () => await linkNodeModules(talk, pluginRoot, []))

    const nodeModules = path.join(talk, 'node_modules')
    stepSync('node_modules が symlink でなく実ディレクトリであることを比べる', () => {
      const info = lstatSync(nodeModules)
      expect(info.isDirectory()).toBe(true)
      expect(info.isSymbolicLink()).toBe(false)
    })
    stepSync('各項目が依存ルートへ解決する相対 symlink であることを比べる', () => {
      for (const name of ['plain-pkg', '@slidev', 'dom-to-pptx']) {
        const link = path.join(nodeModules, name)
        const target = readlinkSync(link)
        expect(lstatSync(link).isSymbolicLink()).toBe(true)
        expect(path.isAbsolute(target)).toBe(false)
        expect(realpathSync(link)).toBe(realpathSync(path.join(dependencyNodeModules, name)))
      }
    })
    stepSync('張り先を比べる', () => {
      expect(result.nodeModulesTarget).toBe(dependencyNodeModules)
    })
  })

  it('.bin と @scope は 1 本の symlink で張る', async () => {
    await explains('`.bin` と `@scope` の張り方のテストです。どちらも配下を個別に張らず、依存ルートの同名の項目を指す 1 本の symlink になることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('.bin と @scope を持つ依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('空の talk-dir を作る', () => makeTalk('talk'))

    await step('.bin と @scope を含めて張る', async () => await linkNodeModules(talk, pluginRoot, []))

    const bin = path.join(talk, 'node_modules', '.bin')
    const scope = path.join(talk, 'node_modules', '@scope')
    stepSync('.bin と @scope が 1 本の symlink であることを比べる', () => {
      expect(lstatSync(bin).isSymbolicLink()).toBe(true)
      expect(lstatSync(scope).isSymbolicLink()).toBe(true)
      expect(realpathSync(bin)).toBe(path.join(dependencyNodeModules, '.bin'))
      expect(realpathSync(scope)).toBe(path.join(dependencyNodeModules, '@scope'))
    })
  })

  it('依存ルートに .bin 以外のドットで始まる項目が存在する場合は、それらを張らない', async () => {
    await explains('`.pnpm`、`.modules.yaml`、`.vite` が依存ルートに存在する場合のテストです。`node_modules` には `.bin` と印のファイルだけが残り、張った項目の数に印のファイルを含めないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('.pnpm・.modules.yaml・.vite を含む依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('空の talk-dir を作る', () => makeTalk('talk'))

    const result = await step('ドットで始まる項目を含む依存ルートから張る', async () => await linkNodeModules(talk, pluginRoot, []))

    const names = stepSync('node_modules の項目名を求める', () => listNames(path.join(talk, 'node_modules')))
    stepSync('張らなかった項目と残った項目を比べる', () => {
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
    stepSync('張った項目の数を比べる', () => {
      // 数えるのは張った項目だけで、印のファイルは含めない。
      expect(result.entries).toBe(5)
    })
  })

  it('依存ルートが runtime/current の symlink の場合は、current を経由する symlink を張り、世代を削除しても切れない', async () => {
    await explains('依存ルートが `runtime/current` の symlink である場合のテストです。張った symlink は世代名を含まず `current` を経由し、`current` が別の世代へ向き直って旧世代を削除しても、新しい世代へ解決することを確認します。')
    const dataDirectory = temporaryRoot('data')
    const runtimeDirectory = path.join(dataDirectory, 'runtime')
    const generation = path.join(runtimeDirectory, 'deps0-src0')
    const currentLink = path.join(runtimeDirectory, 'current')
    stepSync('current が世代を指す依存ルートを用意する', () => {
      seedFullDependencyRoot(generation)
      symlinkSync('deps0-src0', currentLink, 'dir')
    })
    const talk = stepSync('current 用の talk-dir を作る', () => makeTalk('talk-current'))

    const result = await step('current を依存ルートにして node_modules を張る', async () => await linkNodeModules(talk, currentLink, []))

    const link = path.join(talk, 'node_modules', '@slidev')
    stepSync('張り先と symlink が current を経由することを比べる', () => {
      expect(result.nodeModulesTarget).toBe(path.join(runtimeDirectory, 'current', 'node_modules'))
      const target = readlinkSync(link)
      expect(path.isAbsolute(target)).toBe(false)
      expect(target).toContain('current')
      expect(target).not.toContain('deps0-src0')
      expect(realpathSync(link)).toBe(path.join(generation, 'node_modules', '@slidev'))
    })

    // current が別世代へ向き直り、旧世代が消えても、同じ symlink のまま新世代を指す。
    const nextGeneration = path.join(runtimeDirectory, 'deps0-src1')
    stepSync('current を別の世代へ向け直し、旧世代を削除する', () => {
      seedFullDependencyRoot(nextGeneration)
      rmSync(currentLink)
      symlinkSync('deps0-src1', currentLink, 'dir')
      rmSync(generation, { recursive: true, force: true })
    })
    stepSync('symlink が新世代を指すことを比べる', () => {
      expect(realpathSync(link)).toBe(path.join(nextGeneration, 'node_modules', '@slidev'))
    })
  })

  it('talkDirectory が symlink 経由のパスの場合も、物理パスを基準に相対パスを作成する', async () => {
    await explains('`talkDirectory` が symlink 経由のパスで渡された場合のテストです。張った symlink の相対パスが物理パスを基準に作られ、依存ルートの項目へ解決することを確認します。')
    const physicalRoot = temporaryRoot('physical')
    const pluginRoot = path.join(physicalRoot, 'plugin')
    const physicalTalk = path.join(physicalRoot, 'deep', 'talk')
    const aliasTalk = temporaryRoot('alias-talk')
    const dependencyNodeModules = stepSync('依存ルートと、symlink 経由の talk-dir を用意する', () => {
      const nodeModules = seedFullDependencyRoot(pluginRoot)
      mkdirSync(physicalTalk, { recursive: true })
      symlinkSync(physicalTalk, aliasTalk, 'dir')
      return nodeModules
    })

    await step('symlink 経由のパスで node_modules を張る', async () => {
      await linkNodeModules(aliasTalk, pluginRoot, [])
    })

    const link = path.join(physicalTalk, 'node_modules', 'plain-pkg')
    stepSync('相対パスが依存ルートの項目へ解決することを比べる', () => {
      expect(path.resolve(path.dirname(link), readlinkSync(link))).toBe(path.join(dependencyNodeModules, 'plain-pkg'))
    })
  })
})

describe('linkNodeModules (依存ルートの解決)', () => {
  it('plugin-root に node_modules が存在しない場合は、永続層の依存ルートへ張る', async () => {
    await explains('単体配布の plugin-root に `node_modules` が存在しない場合のテストです。環境変数 `CLAUDE_PLUGIN_DATA` 配下の依存ルートが張り先に選ばれ、その項目へ解決することを確認します。')
    const pluginRoot = temporaryRoot('dist-pkg')
    const data = temporaryRoot('data')
    const runtimeNodeModules = stepSync('node_modules の無い plugin-root と、永続層の依存ルートを用意する', () => {
      mkdirSync(pluginRoot, { recursive: true })
      const nodeModules = seedFullDependencyRoot(path.join(data, 'mcp-dist'))
      vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
      return nodeModules
    })
    const talk = stepSync('単体配布用の talk-dir を作る', () => makeTalk('talk-dist'))

    const result = await step('永続層の依存ルートへ張る', async () => await linkNodeModules(talk, pluginRoot, []))

    const link = path.join(talk, 'node_modules', 'plain-pkg')
    stepSync('永続層の依存ルートへ張ったことを比べる', () => {
      expect(result.nodeModulesTarget).toBe(runtimeNodeModules)
      expect(path.isAbsolute(readlinkSync(link))).toBe(false)
      expect(realpathSync(link)).toBe(path.join(runtimeNodeModules, 'plain-pkg'))
    })
  })

  it('node_modules が存在しても実行時の依存を解決できない場合は、永続層の依存ルートへ張る', async () => {
    await explains('plugin-root に空の `node_modules` が存在し、実行時の依存を解決できない場合のテストです。`CLAUDE_PLUGIN_DATA` 配下の依存ルートが張り先に選ばれることを確認します。')
    const pluginRoot = temporaryRoot('shallow-pkg')
    const data = temporaryRoot('data-shallow')
    const runtimeNodeModules = stepSync('空の node_modules を持つ plugin-root と、永続層の依存ルートを用意する', () => {
      mkdirSync(path.join(pluginRoot, 'node_modules'), { recursive: true })
      const nodeModules = seedFullDependencyRoot(path.join(data, 'mcp-dist'))
      vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
      return nodeModules
    })
    const talk = stepSync('依存が浅い場合用の talk-dir を作る', () => makeTalk('talk-shallow'))

    const result = await step('空の node_modules を持つ plugin-root から張る', async () => await linkNodeModules(talk, pluginRoot, []))

    stepSync('永続層の依存ルートへ張ったことを比べる', () => {
      expect(result.nodeModulesTarget).toBe(runtimeNodeModules)
      expect(realpathSync(path.join(talk, 'node_modules', 'plain-pkg'))).toBe(path.join(runtimeNodeModules, 'plain-pkg'))
    })
  })

  it('どの依存ルートにも node_modules が存在しない場合は、symlink-failed で中止し、talk-dir を変更しない', async () => {
    await explains('依存ルートがどこにも存在しない場合のテストです。理由 `symlink-failed` の `SlideCreateRuntimeError` が発生し、既存の `node_modules` の内容が変更されないことを確認します。')
    const pluginRoot = temporaryRoot('no-deps')
    const talk = stepSync('依存ルートの無い環境と、既存の node_modules を持つ talk-dir を用意する', () => {
      mkdirSync(pluginRoot, { recursive: true })
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
      const directory = makeTalk('talk-nodeps')
      mkdirSync(path.join(directory, 'node_modules', 'keep'), { recursive: true })
      return directory
    })

    const rejected = await step('依存ルートの無い環境で node_modules を張る', async () => await rejectionOf(linkNodeModules(talk, pluginRoot, [])))

    stepSync('symlink-failed で中止し、node_modules の中身が変わらないことを比べる', () => {
      expect(rejected).toBeInstanceOf(SlideCreateRuntimeError)
      expect(rejected).toMatchObject({ reason: 'symlink-failed' })
      expect(listNames(path.join(talk, 'node_modules'))).toStrictEqual(['keep'])
    })
  })
})

describe('linkNodeModules (張り直し)', () => {
  it('旧形の symlink 1 本の場合は、実ディレクトリに置き換え、依存ルートを削除しない', async () => {
    await explains('`node_modules` が依存ルートへの symlink 1 本である旧形のテストです。実ディレクトリへ置き換わり、依存ルートの中身が張る前と同じままであることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('@scope/pkg を含む依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const before = stepSync('依存ルートの項目名を控える', () => listNames(dependencyNodeModules))
    const talk = stepSync('node_modules が依存ルートへの symlink 1 本の talk-dir を用意する', () => {
      const directory = makeTalk('talk')
      symlinkSync(path.relative(directory, dependencyNodeModules), path.join(directory, 'node_modules'), 'dir')
      return directory
    })

    await step('旧形の node_modules を張り直す', async () => await linkNodeModules(talk, pluginRoot, []))

    stepSync('node_modules が実ディレクトリになったことを比べる', () => {
      expect(lstatSync(path.join(talk, 'node_modules')).isSymbolicLink()).toBe(false)
      expect(lstatSync(path.join(talk, 'node_modules')).isDirectory()).toBe(true)
    })
    stepSync('依存ルートの中身が変わらないことを比べる', () => {
      expect(listNames(dependencyNodeModules)).toStrictEqual(before)
      expect(listNames(path.join(dependencyNodeModules, '@scope'))).toStrictEqual(['pkg'])
    })
  })

  it('存在しない場所を指す絶対パスの symlink の場合も、張り直す', async () => {
    await explains('`node_modules` が存在しない場所を指す絶対パスの symlink である場合のテストです。実ディレクトリに置き換わり、各項目が相対 symlink で張られることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('張り直し用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('存在しない場所を指す絶対パスの symlink を node_modules に持つ talk-dir を用意する', () => {
      const directory = makeTalk('talk')
      symlinkSync('/abs/wrong', path.join(directory, 'node_modules'), 'dir')
      return directory
    })

    await step('指す先の無い symlink の上から張り直す', async () => await linkNodeModules(talk, pluginRoot, []))

    stepSync('実ディレクトリと相対 symlink になったことを比べる', () => {
      expect(lstatSync(path.join(talk, 'node_modules')).isDirectory()).toBe(true)
      expect(readlinkSync(path.join(talk, 'node_modules', 'plain-pkg')).startsWith('/')).toBe(false)
    })
  })

  it('実ディレクトリの中身を破棄して作り直し、2 回続けて実行しても同じ結果になる', async () => {
    await explains('`node_modules` が古い項目を含む実ディレクトリである場合のテストです。古い項目が残らず、2 回続けて実行しても一覧が一致し、依存ルートの項目が残ることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('plain-pkg を含む依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('古い項目を持つ node_modules の talk-dir を用意する', () => {
      const directory = makeTalk('talk')
      mkdirSync(path.join(directory, 'node_modules', 'stale'), { recursive: true })
      writeFileSync(path.join(directory, 'node_modules', 'stale', 'index.js'), '')
      return directory
    })

    const lists = await step('node_modules を 2 回続けて張り、その都度項目名を求める', async () => {
      await linkNodeModules(talk, pluginRoot, [])
      const first = listNames(path.join(talk, 'node_modules'))
      await linkNodeModules(talk, pluginRoot, [])
      const second = listNames(path.join(talk, 'node_modules'))
      return { first, second }
    })

    stepSync('古い項目が残らず、2 回の結果が一致することを比べる', () => {
      expect(lists.first).not.toContain('stale')
      expect(lists.second).toStrictEqual(lists.first)
      expect(listNames(dependencyNodeModules)).toContain('plain-pkg')
    })
  })

  it('張り直しのとき、実ディレクトリの中の symlink の先にある依存ルートの中身を削除しない', async () => {
    await explains('張り直しを 2 回続けて実行する場合のテストです。symlink の先にある依存ルートのファイルとディレクトリが、削除されずに残ることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('ファイルを含む依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('張り直し用の talk-dir を作る', () => makeTalk('talk'))

    await step('node_modules を 2 回続けて張る', async () => {
      await linkNodeModules(talk, pluginRoot, [])
      await linkNodeModules(talk, pluginRoot, [])
    })

    stepSync('依存ルートのファイルとディレクトリが残ることを比べる', () => {
      expect(readFileSync(path.join(dependencyNodeModules, 'plain-pkg', 'index.js'), 'utf8')).toBe('')
      expect(listNames(path.join(dependencyNodeModules, '@slidev'))).toContain('cli')
    })
  })
})

describe('linkNodeModules (入れ替え)', () => {
  it('テーマの directory が存在せず中断した場合は、既存の node_modules を残す', async () => {
    await explains('テーマの `directory` が存在せず、張る処理が例外で中断する場合のテストです。既存の `node_modules` の内容が変わらず、`talk` に組み立て中のディレクトリが残らないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('中断の確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('既存の node_modules を持つ talk-dir を用意する', () => {
      const directory = makeTalk('talk')
      mkdirSync(path.join(directory, 'node_modules', 'keep'), { recursive: true })
      return directory
    })

    const rejected = await step('存在しない directory のテーマを指定して node_modules を張る', async () => await rejectionOf(linkNodeModules(talk, pluginRoot, [{ name: 'theme-x', directory: temporaryRoot('missing-theme') }])))

    stepSync('例外が発生し、既存の node_modules が変わらないことを比べる', () => {
      expect(rejected).toBeInstanceOf(Error)
      expect(listNames(path.join(talk, 'node_modules'))).toStrictEqual(['keep'])
      expect(listNames(talk)).toStrictEqual(['node_modules'])
    })
  })

  it('組み立ての途中で symlink の作成が失敗した場合は、組み立て中のものを削除し、既存を残す', async () => {
    await explains('テーマ名がファイルの項目の配下になり、組み立て中の作成が失敗する場合のテストです。組み立て中のディレクトリが削除され、既存の `node_modules` が変わらないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const { talk, directory } = stepSync('ファイルの項目を持つ依存ルートと、既存の node_modules を持つ talk-dir を用意する', () => {
      const dependencyNodeModules = seedFullDependencyRoot(pluginRoot)
      writeFileSync(path.join(dependencyNodeModules, 'single-file'), '')
      const talkDirectory = makeTalk('talk')
      mkdirSync(path.join(talkDirectory, 'node_modules', 'keep'), { recursive: true })
      // テーマ名がファイルの項目の配下になると、組み立て中の mkdir が失敗する。
      return { talk: talkDirectory, directory: makeThemeDirectory('theme-a') }
    })

    const rejected = await step('ファイルの項目の配下になるテーマ名で node_modules を張る', async () => await rejectionOf(linkNodeModules(talk, pluginRoot, [{ name: 'single-file/inner', directory }])))

    stepSync('例外が発生し、組み立て中のものは残らず、既存は変わらないことを比べる', () => {
      expect(rejected).toBeInstanceOf(Error)
      expect(listNames(path.join(talk, 'node_modules'))).toStrictEqual(['keep'])
      expect(listNames(talk)).toStrictEqual(['node_modules'])
    })
  })

  it('前回の異常終了で残った組み立て中と入れ替え前のディレクトリを、次の張り直しで削除する', async () => {
    await explains('`node_modules.tmp-` と `node_modules.old-` で始まる名前が前回の異常終了で残っている場合のテストです。次の張り直しで削除され、`talk` に `node_modules` だけが残ることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('残り物の確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('前回の異常終了で残ったディレクトリを持つ talk-dir を用意する', () => {
      const directory = makeTalk('talk')
      mkdirSync(path.join(directory, 'node_modules.tmp-abc123', 'half'), { recursive: true })
      mkdirSync(path.join(directory, 'node_modules.old-def456', 'stale'), { recursive: true })
      symlinkSync(pluginRoot, path.join(directory, 'node_modules.old-ghi789'), 'dir')
      return directory
    })

    await step('残り物のある talk-dir に張り直す', async () => await linkNodeModules(talk, pluginRoot, []))

    stepSync('残りが削除され、依存ルートが残ることを比べる', () => {
      expect(listNames(talk)).toStrictEqual(['node_modules'])
      expect(listNames(pluginRoot)).toContain('node_modules')
    })
  })

  it('張り終えた後の node_modules は、最終の位置を基準に解決する相対 symlink となる', async () => {
    await explains('組み立て用の一時ディレクトリから入れ替えた後の、symlink のテストです。相対パスに `node_modules.tmp-` が含まれず、最終の位置を基準に依存ルートの項目へ解決することを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('@scope/pkg を持つ依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('入れ替え後の確認用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('@scope/theme の置き場を作る', () => makeThemeDirectory('theme-s'))

    await step('入れ替えまで含めて node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: '@scope/theme', directory }])
    })

    const link = path.join(talk, 'node_modules', '@scope', 'pkg')
    stepSync('相対 symlink が最終の位置を基準に解決することを比べる', () => {
      expect(readlinkSync(link)).not.toContain('node_modules.tmp-')
      expect(path.resolve(path.dirname(link), readlinkSync(link))).toBe(path.join(dependencyNodeModules, '@scope', 'pkg'))
    })
  })
})

describe('linkNodeModules (テーマ)', () => {
  it('テーマ名の項目を、テーマの置き場への相対 symlink で張る', async () => {
    await explains('テーマを 1 つ指定した場合のテストです。テーマ名の項目が置き場への相対 symlink になり、その中の `package.json` を読み出せることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('テーマ確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('テーマを張る talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('theme-a の置き場を作る', () => makeThemeDirectory('theme-a'))

    await step('theme-a を指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: 'theme-a', directory }])
    })

    const link = path.join(talk, 'node_modules', 'theme-a')
    stepSync('テーマの項目が置き場への相対 symlink であることを比べる', () => {
      expect(lstatSync(link).isSymbolicLink()).toBe(true)
      expect(path.isAbsolute(readlinkSync(link))).toBe(false)
      expect(realpathSync(link)).toBe(directory)
    })
    const content = stepSync('テーマの package.json を読む', () => readFileSync(path.join(link, 'package.json'), 'utf8'))
    stepSync('package.json の内容を比べる', () => {
      expect(content).toBe(JSON.stringify({ name: 'theme-a' }))
    })
  })

  it('依存ルートと同名のテーマを指定した場合は、テーマを優先し、依存ルートを変更しない', async () => {
    await explains('依存ルートの `plain-pkg` と同じ名前のテーマを指定した場合のテストです。`node_modules` の項目はテーマの置き場へ解決し、依存ルートの `package.json` は変更されないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('plain-pkg を持つ依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('同名テーマ用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('依存ルートと同名のテーマの置き場を用意する', () => makeThemeDirectory('plain-pkg'))

    await step('同名のテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: 'plain-pkg', directory }])
    })

    stepSync('項目がテーマの置き場へ解決することを比べる', () => {
      expect(realpathSync(path.join(talk, 'node_modules', 'plain-pkg'))).toBe(directory)
    })
    const original: unknown = stepSync('依存ルートの package.json を読む', (): unknown => {
      const parsed: unknown = JSON.parse(readFileSync(path.join(dependencyNodeModules, 'plain-pkg', 'package.json'), 'utf8'))
      return parsed
    })
    stepSync('依存ルートの package.json が変わらないことを比べる', () => {
      expect(original).toMatchObject({ name: 'plain-pkg', version: '1.0.0' })
    })
  })

  it('scope 付きのテーマ名の場合は、その scope だけを実ディレクトリにして、配下を 1 本ずつ張る', async () => {
    await explains('`@scope/theme` のような scope 付きのテーマ名を指定した場合のテストです。`@scope` が実ディレクトリになり、`theme` と依存ルートの `pkg` や `other` が並び、依存ルート側には `theme` が追加されないことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('同じ scope の別のパッケージを持つ依存ルートを用意する', () => {
      const nodeModules = seedFullDependencyRoot(pluginRoot)
      writeFakePackage(pluginRoot, '@scope/other')
      return nodeModules
    })
    const talk = stepSync('scope 付きテーマ用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('@scope/theme の置き場を作る', () => makeThemeDirectory('theme-scoped'))

    await step('scope 付きのテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: '@scope/theme', directory }])
    })

    const scope = path.join(talk, 'node_modules', '@scope')
    stepSync('scope が実ディレクトリで、配下を 1 本ずつ張ったことを比べる', () => {
      expect(lstatSync(scope).isDirectory()).toBe(true)
      expect(lstatSync(scope).isSymbolicLink()).toBe(false)
      expect(listNames(scope)).toStrictEqual(['other', 'pkg', 'theme'])
      expect(realpathSync(path.join(scope, 'theme'))).toBe(directory)
      expect(lstatSync(path.join(scope, 'pkg')).isSymbolicLink()).toBe(true)
      expect(realpathSync(path.join(scope, 'pkg'))).toBe(path.join(dependencyNodeModules, '@scope', 'pkg'))
      expect(realpathSync(path.join(scope, 'other'))).toBe(path.join(dependencyNodeModules, '@scope', 'other'))
    })
    stepSync('依存ルートの scope が変わらないことを比べる', () => {
      // 依存ルートの @scope には theme を足さない。
      expect(listNames(path.join(dependencyNodeModules, '@scope'))).toStrictEqual(['other', 'pkg'])
    })
  })

  it('依存ルートに存在しない scope のテーマ名の場合も、scope を作成して張る', async () => {
    await explains('依存ルートに存在しない `@fresh` の scope でテーマ名を指定した場合のテストです。`@fresh` が実ディレクトリとして作成され、配下にテーマだけが張られることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('@fresh を持たない依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('新しい scope 用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('@fresh/theme の置き場を作る', () => makeThemeDirectory('theme-fresh'))

    await step('依存ルートに無い scope のテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: '@fresh/theme', directory }])
    })

    const scope = path.join(talk, 'node_modules', '@fresh')
    stepSync('scope が作成され、配下にテーマだけが張られたことを比べる', () => {
      expect(lstatSync(scope).isDirectory()).toBe(true)
      expect(listNames(scope)).toStrictEqual(['theme'])
      expect(realpathSync(path.join(scope, 'theme'))).toBe(directory)
    })
  })

  it('同じ scope のテーマが 2 つ指定された場合も、どちらも張る', async () => {
    await explains('`@scope/one` と `@scope/two` の 2 つのテーマを指定した場合のテストです。依存ルートの `pkg` を含めて 3 項目が並び、各テーマがそれぞれの置き場へ解決することを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('@scope/pkg を持つ依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('2 つのテーマを張る talk-dir を作る', () => makeTalk('talk'))
    const { first, second } = stepSync('2 つのテーマの置き場を用意する', () => ({ first: makeThemeDirectory('theme-one'), second: makeThemeDirectory('theme-two') }))

    await step('同じ scope の 2 つのテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [
        { name: '@scope/one', directory: first },
        { name: '@scope/two', directory: second },
      ])
    })

    const scope = path.join(talk, 'node_modules', '@scope')
    stepSync('3 項目が並び、各テーマが置き場へ解決することを比べる', () => {
      expect(listNames(scope)).toStrictEqual(['one', 'pkg', 'two'])
      expect(realpathSync(path.join(scope, 'one'))).toBe(first)
      expect(realpathSync(path.join(scope, 'two'))).toBe(second)
    })
  })

  it('テーマの置き場が symlink 経由のパスの場合も、物理パスへ張る', async () => {
    await explains('テーマの `directory` が symlink 経由のパスで渡された場合のテストです。張った symlink の相対パスが、テーマの物理パスへ解決することを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('別名テーマ用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('別名テーマ用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('テーマの置き場と、その symlink を用意する', () => {
      const themeDirectory = makeThemeDirectory('theme-real')
      symlinkSync(themeDirectory, temporaryRoot('alias-theme'), 'dir')
      return themeDirectory
    })
    const alias = temporaryRoot('alias-theme')

    await step('symlink 経由の置き場でテーマを指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: 'theme-real', directory: alias }])
    })

    const link = path.join(talk, 'node_modules', 'theme-real')
    stepSync('相対パスがテーマの物理パスへ解決することを比べる', () => {
      expect(path.resolve(path.dirname(link), readlinkSync(link))).toBe(directory)
    })
  })
})

describe('linkNodeModules (.pecotv-link.json)', () => {
  it('current ではない依存ルートの場合は、印に物理パスとテーマの name と directory を書く', async () => {
    await explains('`.pecotv-link.json` の内容のテストです。`current` ではない依存ルートは種別 `path` の物理パスで、テーマは `name` と `directory` の組で記録されることを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('印の確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('印の確認用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('theme-a の置き場を作る', () => makeThemeDirectory('theme-a'))

    await step('theme-a を指定して印を書かせる', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: 'theme-a', directory }])
    })

    const mark: unknown = stepSync('印のファイルを読む', () => readLinkMark(talk))
    stepSync('印の内容を比べる', () => {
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
    stepSync('current が世代を指す依存ルートを用意する', () => {
      seedFullDependencyRoot(path.join(runtimeDirectory, 'deps0-src0'))
      symlinkSync('deps0-src0', currentLink, 'dir')
    })
    const talk = stepSync('世代の印を書く talk-dir を作る', () => makeTalk('talk-current'))

    await step('current から印を書かせる', async () => {
      await linkNodeModules(talk, currentLink, [])
    })

    const mark = stepSync('印のファイルを読む', () => readLinkMark(talk))
    stepSync('印に世代名が書かれたことを比べる', () => {
      expect(mark).toStrictEqual({ runtime: { kind: 'generation', value: 'deps0-src0' }, themes: [] })
    })
  })
})

describe('isNodeModulesLinkCurrent (印との比較)', () => {
  it('印の依存ルートとテーマが現在の値と一致する場合は、true を返す', async () => {
    await explains('`isNodeModulesLinkCurrent` のテストです。張った直後に同じ依存ルートとテーマで呼び出した場合に、`true` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('一致確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('一致確認用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('theme-a の置き場を作る', () => makeThemeDirectory('theme-a'))
    const themes = [{ name: 'theme-a', directory }]
    await step('theme-a を張って印を書く', async () => {
      await linkNodeModules(talk, pluginRoot, themes)
    })

    const isCurrent = await step('印が現在の値と一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, themes))

    stepSync('印が一致と判定されることを比べる', () => {
      expect(isCurrent).toBe(true)
    })
  })

  it('テーマの directory が symlink 経由の別名でも、実体が同じ場合は、true を返す', async () => {
    await explains('テーマの `directory` を symlink 経由の別名で渡した場合のテストです。物理パスが印と一致するため、`true` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('別名の一致確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('別名の一致確認用の talk-dir を作る', () => makeTalk('talk'))
    const directory = stepSync('theme-a の置き場を作る', () => makeThemeDirectory('theme-a'))
    const alias = temporaryRoot('alias')
    stepSync('置き場への symlink を用意する', () => {
      symlinkSync(directory, alias, 'dir')
    })
    await step('実体のパスで theme-a を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: 'theme-a', directory }])
    })

    const isCurrent = await step('別名の directory で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, [{ name: 'theme-a', directory: alias }]))

    stepSync('別名でも一致と判定されることを比べる', () => {
      expect(isCurrent).toBe(true)
    })
  })

  it('テーマの directory が変わった場合は、false を返す', async () => {
    await explains('張った後にテーマの `directory` を別の場所へ変えて呼び出した場合のテストです。印と一致しないため、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('置き場の変更確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('置き場の変更確認用の talk-dir を作る', () => makeTalk('talk'))
    await step('元の置き場で theme-a を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [{ name: 'theme-a', directory: makeThemeDirectory('theme-a') }])
    })
    const other = temporaryRoot('store', 'other', 'package')
    stepSync('別の置き場を用意する', () => {
      mkdirSync(other, { recursive: true })
    })

    const isCurrent = await step('別の directory で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, [{ name: 'theme-a', directory: other }]))

    stepSync('置き場の変更が検出されることを比べる', () => {
      expect(isCurrent).toBe(false)
    })
  })

  it('テーマの数が印と異なる場合は、false を返す', async () => {
    await explains('テーマなしで張った後に、テーマを 1 つ指定して呼び出した場合のテストです。印のテーマの数と異なるため、`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('テーマ数の確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('テーマ数の確認用の talk-dir を作る', () => makeTalk('talk'))
    await step('テーマ無しで node_modules を張る', async () => await linkNodeModules(talk, pluginRoot, []))

    const isCurrent = await step('テーマを 1 つ指定して印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, [{ name: 'theme-a', directory: makeThemeDirectory('theme-a') }]))

    stepSync('テーマ数の違いが検出されることを比べる', () => {
      expect(isCurrent).toBe(false)
    })
  })

  it('依存ルートの世代が変わった場合は、false を返す', async () => {
    await explains('依存ルートの `current` が別の世代を指す場合のテストです。同じ依存ルートの場合は `true`、別の世代の場合は `false` を返すことを確認します。')
    const runtimeDirectory = temporaryRoot('data', 'runtime')
    const currentLink = path.join(runtimeDirectory, 'current')
    // current が別世代を指す、もう 1 つの置き場。同じ current の向き直しは、解決のキャッシュに阻まれて再現できない。
    const nextRuntimeDirectory = temporaryRoot('next-data', 'runtime')
    const nextCurrentLink = path.join(nextRuntimeDirectory, 'current')
    stepSync('current が別々の世代を指す 2 つの依存ルートを用意する', () => {
      seedFullDependencyRoot(path.join(runtimeDirectory, 'deps0-src0'))
      symlinkSync('deps0-src0', currentLink, 'dir')
      seedFullDependencyRoot(path.join(nextRuntimeDirectory, 'deps0-src1'))
      symlinkSync('deps0-src1', nextCurrentLink, 'dir')
    })
    const talk = stepSync('世代の確認用の talk-dir を作る', () => makeTalk('talk'))
    await step('current を依存ルートにして node_modules を張る', async () => {
      await linkNodeModules(talk, currentLink, [])
    })
    const isSame = await step('同じ依存ルートで印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, currentLink, []))
    stepSync('同じ世代では一致と判定されることを比べる', () => {
      expect(isSame).toBe(true)
    })

    const isChanged = await step('別の世代の依存ルートで印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, nextCurrentLink, []))

    stepSync('別の世代では不一致と判定されることを比べる', () => {
      expect(isChanged).toBe(false)
    })
  })

  it('印のファイルが存在しない旧形の symlink 1 本の場合は、false を返す', async () => {
    await explains('`node_modules` が依存ルートへの symlink 1 本で、印のファイルが存在しない旧形のテストです。`false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    const dependencyNodeModules = stepSync('旧形確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('node_modules が依存ルートへの symlink 1 本の talk-dir を用意する', () => {
      const directory = makeTalk('talk')
      symlinkSync(dependencyNodeModules, path.join(directory, 'node_modules'), 'dir')
      return directory
    })

    const isCurrent = await step('印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, []))

    stepSync('旧形が不一致と判定されることを比べる', () => {
      expect(isCurrent).toBe(false)
    })
  })

  it('張り先が存在しない symlink と node_modules が存在しない場合は、false を返す', async () => {
    await explains('`node_modules` が存在しない場合と、存在しない場所を指す symlink である場合のテストです。どちらの場合も `false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('欠けの確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('node_modules の無い talk-dir を用意する', () => makeTalk('talk'))
    const isMissing = await step('node_modules が無い状態で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, []))
    stepSync('node_modules が無いと不一致になることを比べる', () => {
      expect(isMissing).toBe(false)
    })

    stepSync('存在しない場所を指す symlink を node_modules に置く', () => {
      symlinkSync(temporaryRoot('missing'), path.join(talk, 'node_modules'), 'dir')
    })
    const isDangling = await step('張り先が無い symlink の状態で印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, []))
    stepSync('指す先の無い symlink でも不一致になることを比べる', () => {
      expect(isDangling).toBe(false)
    })
  })

  it('印が JSON として解析できない場合と、形式が異なる場合は、false を返す', async () => {
    await explains('印のファイルを不正な JSON にした場合と、`runtime` が数値になっている場合のテストです。どちらの場合も `false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('印の破損確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('印の破損確認用の talk-dir を作る', () => makeTalk('talk'))
    await step('node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, [])
    })
    const markPath = path.join(talk, 'node_modules', '.pecotv-link.json')

    stepSync('印を不正な JSON にする', () => {
      writeFileSync(markPath, '{not json')
    })
    const isBroken = await step('不正な JSON の印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, []))
    stepSync('不正な JSON が不一致と判定されることを比べる', () => {
      expect(isBroken).toBe(false)
    })

    stepSync('印の runtime を数値にする', () => {
      writeFileSync(markPath, JSON.stringify({ runtime: 1, themes: [] }))
    })
    const isWrongShape = await step('形式の異なる印は一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, []))
    stepSync('形式違いが不一致と判定されることを比べる', () => {
      expect(isWrongShape).toBe(false)
    })
  })

  it('テーマの項目が node_modules から削除されている場合は、false を返す', async () => {
    await explains('張った後にテーマの symlink を削除してから呼び出した場合のテストです。印は一致していても、項目が存在しないため `false` を返すことを確認します。')
    const pluginRoot = temporaryRoot('plugin')
    stepSync('項目削除の確認用の依存ルートを置く', () => seedFullDependencyRoot(pluginRoot))
    const talk = stepSync('項目削除の確認用の talk-dir を作る', () => makeTalk('talk'))
    const themes = [{ name: 'theme-a', directory: makeThemeDirectory('theme-a') }]
    await step('テーマを指定して node_modules を張る', async () => {
      await linkNodeModules(talk, pluginRoot, themes)
    })
    stepSync('テーマの symlink を削除する', () => {
      rmSync(path.join(talk, 'node_modules', 'theme-a'))
    })

    const isCurrent = await step('印が一致するか調べる', async () => await isNodeModulesLinkCurrent(talk, pluginRoot, themes))

    stepSync('項目が無いと不一致になることを比べる', () => {
      expect(isCurrent).toBe(false)
    })
  })
})
