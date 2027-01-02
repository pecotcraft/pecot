import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Before, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber'
import type { Page } from 'playwright'

import { installFakeResponses, unexpectedFakeCalls } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import type { Behavior } from './fixture.js'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')

// Sphinx と tsx を子プロセスで動かすので、既定の 5 秒では足りない
setDefaultTimeout(5 * 60 * 1000)

export interface CommandResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

export class RequirementsWorld extends World {
  // 一時のリポ（requirements の --root）か、Sphinx の作業のディレクトリ
  directory = ''
  // システムテストで、git のテストダブルを配置するディレクトリ。空なら実物の git を使用する
  fakeBin = ''
  command: CommandResult | undefined
  // 要件の JSON と、Sphinx の元と、作成した HTML の置き場
  requirementsJson = ''
  sourceDirectory = ''
  outputDirectory = ''
  // `.feature` の中のタグの場所（<ファイル>:<行>）。重複の報告に含まれるかを見る
  tagLocations: readonly string[] = []
  // JavaScript の結果。例外は Then で投げ直す
  failure: Error | undefined = undefined
  elements: readonly FakeRequirement[] = []
  // 一時のリポに作成する Feature
  features: readonly SiteFeature[] = []
  // 一時のリポの定義書に追加する、振る舞いの項目
  behaviors: readonly Behavior[] = []
  // 「開発者向け」の一覧に載せる project の候補のうち、Feature の無いもの
  otherProjects: readonly string[] = []
  // 一時のリポの packages/pecot-actions/workflows/ に作成するワークフローの名前
  workflows: readonly string[] = ['pecot-review']
  // リポの本物の定義書から作成したサイト。undefined なら、シナリオの一時のリポから作成したサイトを開く
  site: Site | undefined = undefined
  // リリース版のテストレポートに結果の無いプラグイン
  unreportedPlugin = ''
  // 利用者が開いたページ（サイトの中のパス）
  openedPage = ''
  // 利用者が続けて操作する、開いたままのページ
  openTabs: readonly OpenTab[] = []
  // 利用者がブラウザで開いたページごとの、表示の測定の結果
  measurements: readonly PageMeasurement[] = []
  // 利用者が操作した後のページに表示されている内容
  pageContents: PageContents = { lead: '', descriptionRows: [], headings: [], parameters: [], about: [], tableLinks: [], listLinks: [], contentLinks: [], headerLinks: [], menuLinks: [], notice: '', noticeLinks: [], footer: '', tables: [] }
  // ページに表示される説明文
  description = ''
  // 検索の結果のリンクの先（URL）
  searchResults: readonly string[] = []
  // テストレポートの一覧に表示されたテストの名前
  reportTitles: readonly string[] = []
}

export interface Site {
  readonly directory: string
  readonly output: string
  readonly pages: readonly string[]
}

export interface OpenTab {
  readonly tab: Page
  readonly width: number
  readonly page: string
}

export interface SiteFeature {
  readonly project: string
  readonly name: string
  readonly file: string
  // Feature の下の説明文の段落
  readonly description?: readonly string[]
  readonly requirements: readonly SiteRequirement[]
}

export interface SiteRequirement {
  // ページに表示される ID（REQ-001）
  readonly label: string
  readonly id: string
  readonly rule: string
  readonly scenario: 'component' | 'eval' | 'none'
}

// 1 つの幅の画面で開いた 1 つのページの、表示の測定の結果
export interface PageMeasurement {
  readonly width: number
  readonly page: string
  readonly contents: PageContents
  // ページ全体の横の幅（px）
  readonly scrollWidth: number
  // 目次を表示しないページは、本文の右端から外枠の内側の右端までの空白（px）。目次を表示するページは、目次の幅を負の値にする
  readonly rightGap: number
  // 本文の表の外にある段落とリストの、最大の幅（px）
  readonly widestText: number
  // アイコンが無い見出しのリンクの数と、`¶` を含む見出しのリンクの数
  readonly headingLinksWithoutIcon: number
  readonly headingLinksWithMark: number
  // タイトルのリンクのアイコンの visibility。アイコンが無ければ missing
  readonly titleIcon: string
  // ヘッダーのロゴとメニューの、画面の左端と右端からの距離（px）
  readonly headerEdges: readonly [number, number]
  // フッターの内容の、左の余白と右の余白（px）
  readonly footerEdges: readonly [number, number]
  readonly footerLinks: readonly string[]
}

export interface FakeSlot { textContent: string }
export interface FakeLink { hidden: boolean, textContent: string, removed: boolean, remove: () => void }
export interface FakeRequirement {
  readonly id: string
  readonly slot: FakeSlot
  readonly link: FakeLink
}

setWorldConstructor(RequirementsWorld)

// 起動されたディレクトリの下のすべてのファイルを、追跡しているファイルとして答える。git と同じに、パスの順に 1 回ずつ出力する
const LIST_FILES = `shift 3
for spec; do
  case "$spec" in
    *'*'*) find . -type f -name "\${spec##*/}" -printf '%P\\0' ;;
    *) [ ! -e "$spec" ] || find "$spec" -type f -print0 ;;
  esac
done | LC_ALL=C sort -zu`

Before({ tags: '@system' }, function (this: RequirementsWorld) {
  this.fakeBin = temporaryDirectory()
  installFakeResponses(this.fakeBin, 'git', [{ pattern: '\'ls-files -z -- \'*', body: LIST_FILES }])
})

After(async function (this: RequirementsWorld) {
  for (const { tab } of this.openTabs) await tab.close()
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
  if (this.fakeBin === '') return
  const unexpected = unexpectedFakeCalls(this.fakeBin, 'git')
  rmSync(this.fakeBin, { recursive: true, force: true })
  if (unexpected.length > 0) throw new Error(`git の呼び出しが想定と違います: ${unexpected.join(', ')}`)
})

export function temporaryDirectory(): string {
  return mkdtempSync(path.join(tmpdir(), 'docs-site-features-'))
}

export function writeText(root: string, relative: string, text: string): void {
  const target = path.join(root, relative)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, text)
}

// コマンドを、シェルを通さずに起動する。bin は PATH の先頭に追加する
export function runCommand(command: string, arguments_: readonly string[], environment: Readonly<Record<string, string>> = {}, bin = ''): CommandResult {
  // nx が設定する FORCE_COLOR を渡さない。NO_COLOR と両方があると、Node.js が標準エラーに警告を出力する
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'FORCE_COLOR'))
  const searchPath = [bin, process.env['PATH'] ?? ''].filter(directory => directory !== '').join(path.delimiter)
  const run = spawnSync(command, arguments_, { cwd: REPO_ROOT, env: { ...inherited, PATH: searchPath, ...environment }, encoding: 'utf8' })
  return { status: run.status, stdout: run.stdout, stderr: run.stderr }
}

// pnpm は外部のシステムなので、`pnpm exec tsx` を使用せず、tsx の loader を読み込む node で CLI を起動する
const TSX_LOADER = import.meta.resolve('tsx')

// interface-spec のサブコマンドを、シナリオのリポジトリに実行する
export function runInterfaceSpec(world: RequirementsWorld, subcommand: 'validate' | 'links' | 'requirements'): void {
  world.command = runCommand('node', ['--import', TSX_LOADER, 'tools/docs-site/src/cli.ts', subcommand, '--root', world.directory], {}, world.fakeBin)
}

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}

// 本文の 1 つの表の、スクロールの領域の状態
export interface TableRegion {
  readonly isWide: boolean
  readonly isScrollable: boolean
  readonly isFocusable: boolean
  readonly name: string
}

// 開いた 1 つのページに表示されている内容
export interface PageContents {
  // 題の直後の説明文の段落
  readonly lead: string
  // 「説明」の列のある一覧の行。その行のすべてのセルの文字と、「説明」のセルの文字
  readonly descriptionRows: readonly { readonly cells: readonly string[], readonly description: string }[]
  readonly headings: readonly string[]
  readonly parameters: readonly string[]
  readonly about: readonly string[]
  // 本文の表のリンクの先（URL）
  readonly tableLinks: readonly string[]
  // 本文の一覧（toctree）のリンクの先（URL）
  readonly listLinks: readonly string[]
  // 本文のリンクの文字と、リンクの先（URL）
  readonly contentLinks: readonly (readonly [string, string])[]
  readonly headerLinks: readonly string[]
  // 左側のメニューが画面の中にあるときの、メニューのリンクの先（URL）
  readonly menuLinks: readonly string[]
  readonly notice: string
  readonly noticeLinks: readonly (readonly [string, string])[]
  readonly footer: string
  readonly tables: readonly TableRegion[]
}
