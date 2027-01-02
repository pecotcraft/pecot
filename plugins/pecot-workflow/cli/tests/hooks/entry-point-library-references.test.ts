/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは hooks 配下と、ケースの一時ディレクトリ配下のみ */
// hooks 全域のスクリプトが参照する src とテンプレが実在するかの静的な確認。抽出は _helpers/script-references.ts を使う。
import { globSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { compareStrings } from '../parity/baseline.js'
import { createHookCase } from './_helpers/environment.js'
import { isFile } from './_helpers/files.js'
import { toArray, toRecord } from './_helpers/json.js'
import { hooksDirectory, pluginRoot } from './_helpers/paths.js'
import {
  codeLines,
  extractReferences,
  extractTemplateReferences,
  resolveDirectoryVariables,
} from './_helpers/script-references.js'
import type { LibraryReference } from './_helpers/script-references.js'
import { comparePathParts, parseJson } from './_helpers/text.js'

testFeature('PW-HOOK-COMMON')

const entryPoints = globSync('*.sh', { cwd: hooksDirectory }).toSorted(comparePathParts)
// src/tests/ はテスト資材なので外す。
const libraryScripts = globSync('src/**/*.sh', { cwd: hooksDirectory })
  .filter(relative => !relative.split('/').includes('tests'))
  .toSorted(comparePathParts)
const guardedScripts: readonly string[] = [...entryPoints, ...libraryScripts]

// 列挙が空振りして全件通るのを防ぐ下限。
const MIN_GUARDED_SCRIPTS = 20
const MIN_RESOLVED_REFERENCES = 29

const CONFIG_FILES: readonly string[] = ['hooks.json']
const PLUGIN_ROOT_PREFIX = '${CLAUDE_PLUGIN_ROOT}/'

// 抽出器とは独立な「鈍い」走査。
const BLUNT_SH_TOKEN = /[\w./${}%*-]*\.sh(?![\w-])/gu
// `templates/` の直前の否定後読みは、`mytemplates/x.md` から切り出さないためのセグメント境界。

const BLUNT_TEMPLATE_TOKEN = /[\w./${}%*-]*(?<![\w.-])templates\/[\w./${}%*-]*\.md(?![\w-])/gu
// config-dispatcher.sh 側の PLUGIN_HOOKS の根拠行。代入と `${CLAUDE_PLUGIN_ROOT}/hooks` を 1 行内に要求する。
const HOOKS_ROOT_DERIVATION = /^\s*PLUGIN_HOOKS=.*\$\{CLAUDE_PLUGIN_ROOT\}\/hooks/mu

function scriptPath(relative: string): string {
  return path.join(hooksDirectory, relative)
}

function readText(target: string): string {
  return readFileSync(target, 'utf8')
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- RegExp は読むだけ
function allMatches(text: string, pattern: RegExp): string[] {
  return Array.from(text.matchAll(pattern), match => match[0])
}

function bluntShTokens(text: string): string[] {
  return codeLines(text).flatMap(line => allMatches(line, BLUNT_SH_TOKEN))
}

function missingReferencePaths(references: readonly LibraryReference[]): string[] {
  const missing = references.filter(reference => !isFile(reference.path)).map(reference => reference.path)
  return [...new Set(missing)].toSorted(compareStrings)
}

// 鈍い走査で得た全 `.sh` トークンと、抽出器が解決したトークンを、多重集合として比べるために並べて返す。
// `/` を含まない自ファイル名は usage 文字列の自己言及なので、会計から外す。
function tokenAccounting(text: string, references: readonly LibraryReference[], ownName: string): [string[], string[]] {
  const blunt = bluntShTokens(text).filter(token => token.includes('/') || token !== ownName)
  return [blunt.toSorted(compareStrings), references.map(reference => reference.token).toSorted(compareStrings)]
}

function templateTokenAccounting(text: string, references: readonly LibraryReference[]): [string[], string[]] {
  const blunt = codeLines(text).flatMap(line => allMatches(line, BLUNT_TEMPLATE_TOKEN))
  return [blunt.toSorted(compareStrings), references.map(reference => reference.token).toSorted(compareStrings)]
}

// hooks 設定の command から、plugin root 相対のスクリプトのパスを取り出す。
function configCommandScripts(configName: string): string[] {
  const parsed = parseJson(readText(scriptPath(configName)))
  const data = toRecord(parsed, configName)
  const scripts: string[] = []
  const events = Object.values(toRecord(data['hooks'], 'hooks'))
  const blocks = events.flatMap(entries => toArray(entries, 'hooks のイベント'))
  const hooks = blocks.flatMap(block => toArray(toRecord(block, 'エントリ')['hooks'], 'エントリの hooks'))
  for (const hook of hooks) {
    const command = toRecord(hook, 'hook')['command']
    if (typeof command !== 'string') throw new TypeError('command が文字列ではありません')
    // クォートの有無は比較の対象外。command は変数をクォートする。
    const tokens = allMatches(command.replaceAll('"', ''), BLUNT_SH_TOKEN)
    expect(tokens, `command から \`.sh\` を抽出できませんでした: ${command}`).not.toHaveLength(0)
    for (const token of tokens) {
      expect(token.startsWith(PLUGIN_ROOT_PREFIX), `command が \${CLAUDE_PLUGIN_ROOT} 起点でありません: ${command}`).toBe(true)
      scripts.push(token.slice(PLUGIN_ROOT_PREFIX.length))
    }
  }
  return scripts
}

// 例外を投げる処理を実行し、投げられた値を返す。投げなければ undefined を返す。
function captureError(action: () => unknown): unknown {
  try {
    action()
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

const SYNTHETIC_NAME = 'synthetic-entry.sh'
const SYNTHETIC_HEADER
  = '#!/bin/bash\n'
    + 'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"\n'
    + 'LIB_DIR="$SCRIPT_DIR/src/pre-tool-use"\n'
// config-dispatcher.sh を source する src 配下スクリプトの合成ヘッダ。PLUGIN_HOOKS の seed の条件を満たす。
const SYNTHETIC_LIBRARY_HEADER
  = '#!/bin/bash\n'
    + 'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"\n'
    + 'source "${SCRIPT_DIR%/*}/core/config-dispatcher.sh"\n'
const adaptersDirectory = path.join(hooksDirectory, 'src', 'adapters')
const syntheticLibraryDirectory = path.join(hooksDirectory, 'src', 'post-tool-use')

describe('hooks のスクリプトの参照先', () => {
  describe('対象の列挙', () => {
    it.for(CONFIG_FILES.map(label => ({ label })))('hooks 設定 $label の command の指すスクリプトは実在する', async (row) => {
      await explains(`hooks の設定ファイルのテストです。\`${row.label}\` の \`command\` に書かれたスクリプトが、すべてプラグインの中に実在することを確認します。`)
      const configName = givenStepSync('hooks 設定のファイル名がある', () => row.label)
      const scripts = whenStepSync('hooks 設定の command を読む', () => configCommandScripts(configName))
      const missing = whenStepSync('実在しないスクリプトを選ぶ', () => {
        expect(scripts, `${row.label} から command を抽出できませんでした`).not.toHaveLength(0)
        return [...new Set(scripts.filter(script => !isFile(path.join(pluginRoot, script))))].toSorted(compareStrings)
      })
      thenStepSync('実在しないスクリプトが無い', () => {
        expect(missing, `${row.label} の command が実在しないスクリプトを指しています`).toEqual([])
      })
    })

    it('hooks 設定の command はすべてエントリポイントを指す', async () => {
      await explains('hooks の設定ファイルのテストです。`hooks.json` などの `command` の指すスクリプトは、すべて `hooks/` 直下のエントリポイントであり、`src` 内部を直接指していないことを確認します。')
      const enumerated = givenStepSync('hooks/ 直下のエントリポイントが列挙されている', () => new Set(entryPoints.map(relative => path.posix.join('hooks', relative))))
      for (const configName of CONFIG_FILES) {
        const scripts = whenStepSync('hooks 設定の command を読む', () => configCommandScripts(configName))
        const unenumerated = whenStepSync('エントリポイントでない command を選ぶ', () => {
          expect(scripts, `${configName} から command を抽出できませんでした`).not.toHaveLength(0)
          return [...new Set(scripts)].filter(script => !enumerated.has(script)).toSorted(compareStrings)
        })
        thenStepSync('エントリポイントでない command が無い', () => {
          expect(unenumerated, `${configName} の command がエントリポイント（hooks/ 直下）ではありません。hooks 設定は src 内部を直接指さない規約`).toEqual([])
        })
      }
    })

    it('ガード対象の列挙は下限を割らない', async () => {
      await explains('走査対象の列挙のテストです。エントリポイントと `src` 配下のスクリプトが、それぞれ 1 件以上、合計で下限の 25 件以上列挙されることを確認します。')
      const minimum = givenStepSync('ガード対象の件数の下限が決まっている', () => MIN_GUARDED_SCRIPTS)
      const counts = whenStepSync('列挙した件数を数える', () => ({ guarded: guardedScripts.length, entry: entryPoints.length, library: libraryScripts.length }))
      thenStepSync('列挙した件数が下限を割らない', () => {
        expect(counts.guarded, `ガード対象が ${String(counts.guarded)} 件しか列挙できていません`).toBeGreaterThanOrEqual(minimum)
        expect(counts.entry, 'hooks/ 直下のエントリポイントが 0 件です').toBeGreaterThan(0)
        expect(counts.library, 'src 配下のスクリプトが 0 件です').toBeGreaterThan(0)
      })
    })

    it('全対象を通算した解決参照の数は下限を割らない', async () => {
      await explains('スクリプトの参照の抽出のテストです。すべての走査対象から解決できた `src` スクリプトへの参照が、通算で下限の 39 件以上であることを確認します。')
      const minimum = givenStepSync('解決参照の件数の下限が決まっている', () => MIN_RESOLVED_REFERENCES)
      const total = whenStepSync('全対象の参照を数える', () => guardedScripts
        .map(relative => extractReferences(readText(scriptPath(relative)), path.dirname(scriptPath(relative)), pluginRoot).length)
        .reduce((sum, count) => sum + count, 0))
      thenStepSync('参照の数が下限を割らない', () => {
        expect(total, `解決できた参照が通算 ${String(total)} 件しかありません`).toBeGreaterThanOrEqual(minimum)
      })
    })
  })

  describe('参照の実在とトークン会計', () => {
    const rows = guardedScripts.map(label => ({ label }))

    it.for(rows)('$label が呼ぶ src スクリプトはすべて実在する', async (row) => {
      await explains(`スクリプトの参照先のテストです。\`${row.label}\` が呼ぶ \`src\` のスクリプトが、すべて実在することを確認します。`)
      const target = givenStepSync('走査対象のスクリプトのパスがある', () => scriptPath(row.label))
      const references = whenStepSync('スクリプトの参照を抽出する', () => extractReferences(readText(target), path.dirname(target), pluginRoot))
      thenStepSync('実在しない参照が無い', () => {
        expect(missingReferencePaths(references), `${row.label} が存在しないスクリプトを呼んでいます`).toEqual([])
      })
    })

    it.for(rows)('$label の非コメント行の .sh トークンはすべて抽出器が解決している', async (row) => {
      await explains(`スクリプトの参照の抽出のテストです。\`${row.label}\` のコメントでない行に出てくる \`.sh\` の名前が、すべて抽出器によって解決されていることを確認します。`)
      const target = givenStepSync('走査対象のスクリプトのパスがある', () => scriptPath(row.label))
      const text = givenStepSync('スクリプトの本文がある', () => readText(target))
      const references = whenStepSync('スクリプトの参照を抽出する', () => extractReferences(text, path.dirname(target), pluginRoot))
      const [blunt, extracted] = whenStepSync('.sh トークンを数える', () => tokenAccounting(text, references, path.basename(target)))
      thenStepSync('抽出器が全トークンを解決している', () => {
        const unresolved = [...new Set(blunt)].filter(token => !extracted.includes(token)).toSorted(compareStrings)
        expect(blunt, `${row.label} の .sh トークンに抽出器が解決していないものがあります。未解決: ${JSON.stringify(unresolved)}`).toEqual(extracted)
      })
    })

    it.for(rows)('$label が読むテンプレはすべて実在する', async (row) => {
      await explains(`テンプレートの参照先のテストです。\`${row.label}\` の読むテンプレートは、すべて実在することを確認します。`)
      const target = givenStepSync('走査対象のスクリプトのパスがある', () => scriptPath(row.label))
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(readText(target), path.dirname(target), pluginRoot))
      thenStepSync('実在しない参照が無い', () => {
        expect(missingReferencePaths(references), `${row.label} が存在しないテンプレを参照しています`).toEqual([])
      })
    })

    it.for(rows)('$label の非コメント行のテンプレトークンはすべて抽出器が解決している', async (row) => {
      await explains(`テンプレートの参照の抽出のテストです。\`${row.label}\` のコメントでない行に出てくるテンプレートの名前が、すべて抽出器によって解決されていることを確認します。`)
      const target = givenStepSync('走査対象のスクリプトのパスがある', () => scriptPath(row.label))
      const text = givenStepSync('スクリプトの本文がある', () => readText(target))
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(text, path.dirname(target), pluginRoot))
      const [blunt, extracted] = whenStepSync('テンプレトークンを数える', () => templateTokenAccounting(text, references))
      thenStepSync('抽出器が全トークンを解決している', () => {
        const unresolved = [...new Set(blunt)].filter(token => !extracted.includes(token)).toSorted(compareStrings)
        expect(blunt, `${row.label} のテンプレトークンに抽出器が解決していないものがあります。未解決: ${JSON.stringify(unresolved)}`).toEqual(extracted)
      })
    })
  })

  describe('抽出器の前提', () => {
    it('config-dispatcher.sh は ${CLAUDE_PLUGIN_ROOT}/hooks から PLUGIN_HOOKS を導く行を持つ', async () => {
      await explains('抽出器の前提のテストです。`config-dispatcher.sh` に、`CLAUDE_PLUGIN_ROOT` 配下の `hooks` から `PLUGIN_HOOKS` を導く代入の行が存在することを確認します。')
      const target = givenStepSync('config-dispatcher.sh のパスがある', () => path.join(hooksDirectory, 'src', 'core', 'config-dispatcher.sh'))
      const dispatcher = whenStepSync('config-dispatcher.sh を読む', () => readText(target))
      thenStepSync('PLUGIN_HOOKS の導出行がある', () => {
        expect(HOOKS_ROOT_DERIVATION.test(dispatcher), 'PLUGIN_HOOKS の導出行がありません。PLUGIN_HOOKS の seed の前提が崩れています').toBe(true)
      })
    })
  })

  describe('抽出器の自己テスト', () => {
    it('実在しない src への参照を検出する', async () => {
      await explains('抽出器の自己テストです。存在しない `src` のスクリプトを呼ぶコードを渡した場合に、その参照が実在しないものとして検出されることを確認します。')
      const text = givenStepSync('存在しない src のスクリプトを呼ぶコードがある', () => `${SYNTHETIC_HEADER}echo "$INPUT" | "$LIB_DIR/does-not-exist.sh"\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      thenStepSync('実在しない参照として検出される', () => {
        expect(missingReferencePaths(references)).toEqual([path.join(hooksDirectory, 'src', 'pre-tool-use', 'does-not-exist.sh')])
      })
    })

    it('未知のディレクトリ変数の参照は解決せずエラーにする', async () => {
      await explains('抽出器の自己テストです。未知のディレクトリ変数を使った参照を渡した場合に、解決せずに変数名を含む例外が発生することを確認します。')
      const text = givenStepSync('未知のディレクトリ変数を使う参照がある', () => `${SYNTHETIC_HEADER}"$UNKNOWN_DIR/handler.sh"\n`)
      const error = whenStepSync('参照を抽出する', () => captureError(() => extractReferences(text, hooksDirectory, pluginRoot)))
      thenStepSync('変数名を含む例外になる', () => {
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('UNKNOWN_DIR'))
      })
    })

    it('値が .sh で終わる代入はディレクトリ変数として登録しない', async () => {
      await explains('抽出器の自己テストです。値が `.sh` で終わる代入を、ディレクトリ変数として登録せず、その変数を使った参照は例外が発生することを確認します。')
      const text = givenStepSync('値が .sh で終わる代入がある', () => `${SYNTHETIC_HEADER}HELPER="$LIB_DIR/helper.sh"\n`)
      const directoryVariables = whenStepSync('ディレクトリ変数を解決する', () => resolveDirectoryVariables(text, hooksDirectory, pluginRoot))
      const error = whenStepSync('その変数を使った参照を抽出する', () => captureError(() => extractReferences(`${text}"$HELPER/nested.sh"\n`, hooksDirectory, pluginRoot)))
      thenStepSync('変数は登録されず、参照で例外になる', () => {
        expect(directoryVariables.has('HELPER')).toBe(false)
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('$HELPER/nested.sh'))
      })
    })

    it('.sh 以外の拡張子を持つ値もディレクトリ変数として登録しない', async () => {
      await explains('抽出器の自己テストです。値が `.md` のファイルを指す代入を、ディレクトリ変数として登録せず、その変数を使った参照は例外が発生することを確認します。')
      const text = givenStepSync('値が .md のファイルを指す代入がある', () => `${SYNTHETIC_LIBRARY_HEADER}TEMPLATE="\${PLUGIN_HOOKS}/templates/reminder.md"\n`)
      const directoryVariables = whenStepSync('ディレクトリ変数を解決する', () => resolveDirectoryVariables(text, adaptersDirectory, pluginRoot))
      const error = whenStepSync('その変数を使った参照を抽出する', () => captureError(() => extractReferences(`${text}"$TEMPLATE/nested.sh"\n`, adaptersDirectory, pluginRoot)))
      thenStepSync('変数は登録されず、参照で例外になる', () => {
        expect(directoryVariables.has('TEMPLATE')).toBe(false)
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('$TEMPLATE/nested.sh'))
      })
    })

    it('同名のディレクトリ変数を 2 回代入するとエラーにする', async () => {
      await explains('抽出器の自己テストです。同じ名前のディレクトリ変数に 2 回代入するコードを渡した場合に、変数名を含む例外が発生することを確認します。')
      const text = givenStepSync('同じ名前のディレクトリ変数に 2 回代入するコードがある', () => `${SYNTHETIC_HEADER}LIB_DIR="$SCRIPT_DIR/src/post-tool-use"\n"$LIB_DIR/auto-push.sh"\n`)
      const error = whenStepSync('参照を抽出する', () => captureError(() => extractReferences(text, hooksDirectory, pluginRoot)))
      thenStepSync('変数名を含む例外になる', () => {
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('LIB_DIR'))
      })
    })

    it('seed 済みの PLUGIN_HOOKS への実代入は重複として扱わない', async () => {
      await explains('抽出器の自己テストです。あらかじめ設定された `PLUGIN_HOOKS` に実際の代入があっても、重複として扱わず、プラグインの `hooks` ディレクトリを値に持つことを確認します。')
      const text = givenStepSync('PLUGIN_HOOKS への実代入がある', () => `${SYNTHETIC_LIBRARY_HEADER}PLUGIN_HOOKS="\${CLAUDE_PLUGIN_ROOT}/hooks"\n`)
      const directoryVariables = whenStepSync('ディレクトリ変数を解決する', () => resolveDirectoryVariables(text, adaptersDirectory, pluginRoot))
      thenStepSync('PLUGIN_HOOKS の値がプラグインの hooks ディレクトリになっている', () => {
        expect(directoryVariables.get('PLUGIN_HOOKS')).toBe(path.join(pluginRoot, 'hooks'))
      })
    })

    it('CLAUDE_PLUGIN_ROOT の再代入は、seed の除外が PLUGIN_HOOKS に限られるのでエラーにする', async () => {
      await explains('抽出器の自己テストです。`CLAUDE_PLUGIN_ROOT` を再代入するコードを渡した場合に、`PLUGIN_HOOKS` と違って例外が発生することを確認します。')
      const text = givenStepSync('CLAUDE_PLUGIN_ROOT を再代入するコードがある', () => `${SYNTHETIC_LIBRARY_HEADER}CLAUDE_PLUGIN_ROOT="$SCRIPT_DIR/elsewhere"\n`)
      const error = whenStepSync('参照を抽出する', () => captureError(() => extractReferences(text, adaptersDirectory, pluginRoot)))
      thenStepSync('変数名を含む例外になる', () => {
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('CLAUDE_PLUGIN_ROOT'))
      })
    })

    it('変数プレフィックスのない参照は抽出されず、会計の不一致として現れる', async () => {
      await explains('抽出器の自己テストです。変数の接頭辞がない `.sh` の参照を渡した場合に、抽出は 0 件になり、会計では未解決のトークンとして残ることを確認します。')
      const text = givenStepSync('変数の接頭辞がない .sh の参照がある', () => `${SYNTHETIC_HEADER}bash src/pre-tool-use/handler.sh\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      const [blunt, extracted] = whenStepSync('.sh トークンを数える', () => tokenAccounting(text, references, SYNTHETIC_NAME))
      thenStepSync('抽出は 0 件で、未解決のトークンが残る', () => {
        expect(extracted).toEqual([])
        expect(blunt).toEqual(['src/pre-tool-use/handler.sh'])
      })
    })

    it('自ファイル名の裸トークン（usage 文字列）は会計から外れる', async () => {
      await explains('抽出器の自己テストです。使い方の文字列に自分のファイル名だけが出てくる場合に、そのトークンが会計の対象から除外されることを確認します。')
      const text = givenStepSync('使い方の文字列に自分のファイル名だけが出てくるコードがある', () => `${SYNTHETIC_HEADER}echo "Usage: ${SYNTHETIC_NAME} <core-script>" >&2\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      const accounting = whenStepSync('.sh トークンを数える', () => tokenAccounting(text, references, SYNTHETIC_NAME))
      thenStepSync('会計が空になっている', () => {
        expect(accounting).toEqual([[], []])
      })
    })

    it('自己名の例外は他ファイルの裸 basename まで免除しない', async () => {
      await explains('抽出器の自己テストです。使い方の文字列に他のファイル名が出てくる場合に、自己名の例外が適用されず、会計では未解決のトークンとして残ることを確認します。')
      const text = givenStepSync('使い方の文字列に他のファイル名が出てくるコードがある', () => `${SYNTHETIC_HEADER}echo "Usage: other-handler.sh <core-script>" >&2\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      const [blunt, extracted] = whenStepSync('.sh トークンを数える', () => tokenAccounting(text, references, SYNTHETIC_NAME))
      thenStepSync('抽出は 0 件で、未解決のトークンが残る', () => {
        expect(extracted).toEqual([])
        expect(blunt).toEqual(['other-handler.sh'])
      })
    })

    it('.sh で始まる別拡張子（foo.shellcheckrc）はテスト用のトークンにしない', async () => {
      await explains('抽出器の自己テストです。`foo.shellcheckrc` のように `.sh` で始まる別の拡張子を、スクリプトのトークンとして誤って抽出しないことを確認します。')
      const text = givenStepSync('.sh で始まる別の拡張子のファイルを指すコードがある', () => `${SYNTHETIC_HEADER}cat "$LIB_DIR/foo.shellcheckrc"\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      const accounting = whenStepSync('.sh トークンを数える', () => tokenAccounting(text, references, SYNTHETIC_NAME))
      thenStepSync('会計が空になっている', () => {
        expect(accounting).toEqual([[], []])
      })
    })

    it('行頭と行末のコメント内の .sh は両系統とも 0 件になる', async () => {
      await explains('抽出器の自己テストです。行頭と行末のコメントの中に `.sh` の名前がある場合に、抽出と会計のどちらでも 0 件になることを確認します。')
      const text = givenStepSync('行頭と行末のコメントの中に .sh の名前を含むコードがある', () => `${SYNTHETIC_HEADER}# merge-hook-outputs.sh で出力を統合する\n`
        + 'export HOOK_EVENT_NAME="PreToolUse"  # auto-push.sh 側で参照する\n')
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      const accounting = whenStepSync('.sh トークンを数える', () => tokenAccounting(text, references, SYNTHETIC_NAME))
      thenStepSync('会計が空になっている', () => {
        expect(accounting).toEqual([[], []])
      })
    })

    it('BASH_SOURCE 版の自己ディレクトリ、${VAR} 形、サブディレクトリ、CLAUDE_PLUGIN_ROOT を解決する', async () => {
      await explains('抽出器の自己テストです。`BASH_SOURCE` を使う自己ディレクトリ・波括弧つきの変数・サブディレクトリ・`CLAUDE_PLUGIN_ROOT` の各形式の参照を、正しいパスに解決することを確認します。')
      const text = givenStepSync('BASH_SOURCE 版の自己ディレクトリ・波括弧つきの変数・CLAUDE_PLUGIN_ROOT の参照を含むコードがある', () => '#!/bin/bash\n'
        + 'SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"\n'
        + 'GUARD_DIR="$SELF_DIR/src"\n'
        + 'echo "$INPUT" | "${GUARD_DIR}/adapters/claude-bash-guards.sh"\n'
        + '"${CLAUDE_PLUGIN_ROOT}/hooks/src/core/pecot-dir-init.sh"\n')
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, hooksDirectory, pluginRoot))
      thenStepSync('各参照が正しいパスに解決され、すべて実在する', () => {
        expect(references.map(reference => reference.path)).toEqual([
          path.join(hooksDirectory, 'src', 'adapters', 'claude-bash-guards.sh'),
          path.join(pluginRoot, 'hooks', 'src', 'core', 'pecot-dir-init.sh'),
        ])
        expect(missingReferencePaths(references)).toEqual([])
      })
    })

    it('${VAR%/*} の親ディレクトリ剥がしは 1 段上を起点に解決する', async () => {
      await explains('抽出器の自己テストです。`SCRIPT_DIR` の末尾を `%/*` で取り除いた参照を渡した場合に、1 段上のディレクトリを起点にして解決することを確認します。')
      const text = givenStepSync('SCRIPT_DIR の末尾を %/* で取り除いた参照がある', () => `${SYNTHETIC_LIBRARY_HEADER}source "\${SCRIPT_DIR%/*}/core/gh-command-check.sh"\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, adaptersDirectory, pluginRoot))
      thenStepSync('1 段上のディレクトリを起点に解決され、すべて実在する', () => {
        expect(references.map(reference => reference.path)).toEqual([
          path.join(hooksDirectory, 'src', 'core', 'config-dispatcher.sh'),
          path.join(hooksDirectory, 'src', 'core', 'gh-command-check.sh'),
        ])
        expect(missingReferencePaths(references)).toEqual([])
      })
    })

    it('%/* 以外の % 修飾は解決せずエラーにする', async () => {
      await explains('抽出器の自己テストです。`%/*` 以外の `%` による修飾を使った参照を渡した場合に、解決せずに例外が発生することを確認します。')
      const text = givenStepSync('%/* 以外の % 修飾を使った参照がある', () => `${SYNTHETIC_LIBRARY_HEADER}source "\${SCRIPT_DIR%/src/*}/core/gh-command-check.sh"\n`)
      const error = whenStepSync('参照を抽出する', () => captureError(() => extractReferences(text, adaptersDirectory, pluginRoot)))
      thenStepSync('修飾を含む例外になる', () => {
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('SCRIPT_DIR%/src/*'))
      })
    })

    it('config-dispatcher.sh を source していれば ${PLUGIN_HOOKS} 起点を解決する', async () => {
      await explains('抽出器の自己テストです。`config-dispatcher.sh` を読み込むスクリプトでは、`PLUGIN_HOOKS` を起点とする参照が、`hooks` ディレクトリのパスに解決されることを確認します。')
      const text = givenStepSync('config-dispatcher.sh を source して PLUGIN_HOOKS 起点の参照を持つコードがある', () => `${SYNTHETIC_LIBRARY_HEADER}CORE_DIR="\${PLUGIN_HOOKS}/src/core"\n"$CORE_DIR/gh-command-check.sh"\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, adaptersDirectory, pluginRoot))
      thenStepSync('hooks ディレクトリのパスに解決され、すべて実在する', () => {
        expect(references.map(reference => reference.path)).toEqual([
          path.join(hooksDirectory, 'src', 'core', 'config-dispatcher.sh'),
          path.join(hooksDirectory, 'src', 'core', 'gh-command-check.sh'),
        ])
        expect(missingReferencePaths(references)).toEqual([])
      })
    })

    it('config-dispatcher.sh を source しないスクリプトの ${PLUGIN_HOOKS} は未解決にする', async () => {
      await explains('抽出器の自己テストです。`config-dispatcher.sh` を読み込まないスクリプトが `PLUGIN_HOOKS` を使った場合に、未解決として例外が発生することを確認します。')
      const text = givenStepSync('config-dispatcher.sh を source せず PLUGIN_HOOKS 起点の参照を持つコードがある', () => `${SYNTHETIC_HEADER}"\${PLUGIN_HOOKS}/src/core/gh-command-check.sh"\n`)
      const error = whenStepSync('参照を抽出する', () => captureError(() => extractReferences(text, hooksDirectory, pluginRoot)))
      thenStepSync('PLUGIN_HOOKS を含む例外になる', () => {
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('PLUGIN_HOOKS'))
      })
    })

    it('末尾に config-dispatcher.sh を含む別名ファイルの source では seed しない', async () => {
      await explains('抽出器の自己テストです。`my-config-dispatcher.sh` のように、末尾だけが同じ別名のファイルを読み込んでも、`PLUGIN_HOOKS` を設定せず、参照で例外が発生することを確認します。')
      const text = givenStepSync('末尾だけが config-dispatcher.sh と同じ別名のファイルを source するコードがある', () => '#!/bin/bash\n'
        + 'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"\n'
        + 'source "${SCRIPT_DIR%/*}/core/my-config-dispatcher.sh"\n'
        + '"${PLUGIN_HOOKS}/src/core/gh-command-check.sh"\n')
      const directoryVariables = whenStepSync('ディレクトリ変数を解決する', () => resolveDirectoryVariables(text, adaptersDirectory, pluginRoot))
      const error = whenStepSync('参照を抽出する', () => captureError(() => extractReferences(text, adaptersDirectory, pluginRoot)))
      thenStepSync('PLUGIN_HOOKS は seed されず、参照で例外になる', () => {
        expect(directoryVariables.has('PLUGIN_HOOKS')).toBe(false)
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('PLUGIN_HOOKS'))
      })
    })

    it('崩れた symlink への参照を実在ありと判定しない', async () => {
      await explains('抽出器の自己テストです。リンク先が存在しない symlink を参照するコードを渡した場合に、その参照を実在するものとして扱わず、存在しないものとして検出することを確認します。')
      const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
      const coreDirectory = path.join(hookCase.temporaryPath, 'hooks', 'src', 'core')
      givenStepSync('src/core に、リンク先の無い symlink が置かれている', () => {
        mkdirSync(coreDirectory, { recursive: true })
        symlinkSync(path.join(hookCase.temporaryPath, 'nowhere.sh'), path.join(coreDirectory, 'dangling.sh'))
      })
      const text = givenStepSync('その symlink を参照するコードがある', () => `${SYNTHETIC_HEADER}"$SCRIPT_DIR/src/core/dangling.sh"\n`)
      const references = whenStepSync('参照を抽出する', () => extractReferences(text, path.join(hookCase.temporaryPath, 'hooks'), hookCase.temporaryPath))
      thenStepSync('実在しない参照として検出される', () => {
        expect(missingReferencePaths(references)).toEqual([path.join(coreDirectory, 'dangling.sh')])
      })
    })
  })

  describe('テンプレ参照抽出器の自己テスト', () => {
    it('実在しないテンプレへの参照を検出する', async () => {
      await explains('テンプレートの参照の抽出器の自己テストです。存在しないテンプレートを指す参照を渡した場合に、その参照が実在しないものとして検出されることを確認します。')
      const text = givenStepSync('存在しないテンプレートを指す参照がある', () => `${SYNTHETIC_LIBRARY_HEADER}TEMPLATE="\${PLUGIN_HOOKS}/templates/does-not-exist.md"\n`)
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(text, syntheticLibraryDirectory, pluginRoot))
      thenStepSync('実在しない参照として検出される', () => {
        expect(missingReferencePaths(references)).toEqual([path.join(hooksDirectory, 'templates', 'does-not-exist.md')])
      })
    })

    it('config-dispatcher.sh を source しないスクリプトのテンプレ参照は未解決にする', async () => {
      await explains('テンプレートの参照の抽出器の自己テストです。`config-dispatcher.sh` を読み込まないスクリプトが `PLUGIN_HOOKS` を使った場合に、未解決として例外が発生することを確認します。')
      const text = givenStepSync('config-dispatcher.sh を source せず PLUGIN_HOOKS 起点のテンプレ参照を持つコードがある', () => `${SYNTHETIC_HEADER}TEMPLATE="\${PLUGIN_HOOKS}/templates/reminder.md"\n`)
      const error = whenStepSync('テンプレの参照を抽出する', () => captureError(() => extractTemplateReferences(text, hooksDirectory, pluginRoot)))
      thenStepSync('PLUGIN_HOOKS を含む例外になる', () => {
        expect(error).toBeInstanceOf(Error)
        expect(error).toHaveProperty('message', expect.stringContaining('PLUGIN_HOOKS'))
      })
    })

    it('コメント内のテンプレ参照は抽出と会計のどちらでも 0 件になる', async () => {
      await explains('テンプレートの参照の抽出器の自己テストです。コメントの中にテンプレートの名前がある場合に、抽出と会計のどちらでも 0 件になることを確認します。')
      const text = givenStepSync('コメントの中にテンプレートの名前を含むコードがある', () => `${SYNTHETIC_LIBRARY_HEADER}# \${PLUGIN_HOOKS}/templates/reminder.md を読み込む\n`
        + 'MODE="quick"  # ${PLUGIN_HOOKS}/templates/reminder-quick.md を使う\n')
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(text, syntheticLibraryDirectory, pluginRoot))
      const accounting = whenStepSync('テンプレトークンを数える', () => templateTokenAccounting(text, references))
      thenStepSync('会計が空になっている', () => {
        expect(accounting).toEqual([[], []])
      })
    })

    it('.md で始まる別拡張子（x.mdx）はテスト用のテンプレトークンにしない', async () => {
      await explains('テンプレートの参照の抽出器の自己テストです。`reminder.mdx` のように `.md` で始まる別の拡張子を、テンプレートのトークンとして誤って抽出しないことを確認します。')
      const text = givenStepSync('.md で始まる別の拡張子のファイルを指すコードがある', () => `${SYNTHETIC_LIBRARY_HEADER}TEMPLATE="\${PLUGIN_HOOKS}/templates/reminder.mdx"\n`)
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(text, syntheticLibraryDirectory, pluginRoot))
      const accounting = whenStepSync('テンプレトークンを数える', () => templateTokenAccounting(text, references))
      thenStepSync('会計が空になっている', () => {
        expect(accounting).toEqual([[], []])
      })
    })

    it('templates/ セグメントを含まない .md は抽出と会計のどちらの対象にもならない', async () => {
      await explains('テンプレートの参照の抽出器の自己テストです。`templates/` を含まない `.md` のパスは、抽出と会計のどちらの対象にもならないことを確認します。')
      const text = givenStepSync('templates/ を含まない .md のパスを含むコードがある', () => `${SYNTHETIC_LIBRARY_HEADER}PLAN_FILE="$HOME/.claude/plans/\${SLUG}.md"\n`
        + 'echo "CLAUDE.mdのルール"\n')
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(text, syntheticLibraryDirectory, pluginRoot))
      const accounting = whenStepSync('テンプレトークンを数える', () => templateTokenAccounting(text, references))
      thenStepSync('会計が空になっている', () => {
        expect(accounting).toEqual([[], []])
      })
    })

    it('cli/templates/comment/plan.md のような深い相対パスも対象に入る', async () => {
      await explains('テンプレートの参照の抽出器の自己テストです。`cli/templates/` を含む深い相対パスの参照も、対象として抽出され、実在するものとして扱われることを確認します。')
      const text = givenStepSync('cli/templates/ を含む深い相対パスの参照がある', () => `${SYNTHETIC_HEADER}REMIND="\${CLAUDE_PLUGIN_ROOT}/cli/templates/comment/plan.md"\n`)
      const references = whenStepSync('テンプレの参照を抽出する', () => extractTemplateReferences(text, hooksDirectory, pluginRoot))
      thenStepSync('深い相対パスが抽出され、実在する', () => {
        expect(references.map(reference => reference.path)).toEqual([path.join(pluginRoot, 'cli', 'templates', 'comment', 'plan.md')])
        expect(missingReferencePaths(references)).toEqual([])
      })
    })
  })
})
