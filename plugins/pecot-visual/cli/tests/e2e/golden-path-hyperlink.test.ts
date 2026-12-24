// --force 再生成 + hyperlink 包括ケース。xpath-cases.yml の 4 case を create → convert の最終出力へ当てる（期待結果は project 依存のため閾値だけここで与える）。
// Chromium cache 不在時は describe ごと skip する（install は golden-path-create-convert が担う）。timeout 階層は #506。

/* eslint-disable security/detect-non-literal-fs-filename */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'

import { isBrowserReady } from '../_helpers/browser-ready.js'
import {
  assertCliBuilt,
  createPecotvRunner,
  lastEvent,
  createFixtureThemeSpec,
} from '../_helpers/pecotv-e2e-run.js'
import { aggregateCount, extractFromPptx } from '../_helpers/xpath-extract.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { FIXTURE_THEMES } from '../_helpers/theme-fixtures.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, step, thenStep, thenStepSync, whenStep } from '../_helpers/step.js'

const HERE = import.meta.dirname
const CLI_TS_ROOT = path.resolve(HERE, '..', '..')
const XPATH_CASES = path.join(CLI_TS_ROOT, 'tests', 'e2e', 'xpath-cases.yml')

// 並列計測の本 CUJ 最悪 10.0s にマージン 4.4 倍を取り 45s へ切り上げ。
// hang regression を SIGTERM kill (600s) より手前で落とす上限。
const DURATION_CEILING_MS = durationCeilingMs(45_000)

interface XPathCase {
  readonly id: string
  readonly description: string
  readonly parts: readonly string[]
  readonly xpath: string
  readonly extract: string
}

interface CaseFile {
  readonly namespaces: Readonly<Record<string, string>>
  readonly cases: readonly XPathCase[]
}

const temporaryRoot = useTemporaryDirectory('pecotv-e2e-hyperlink-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'golden-path/hyperlink',
  isUnexpectedExit: status => status !== 0,
})

/**
fixture テーマの宣言（pecot-theme.json）の pptx.eastAsianFont。期待結果は宣言から取る。
*/
function declaredEastAsianFont(): string {
  // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
  const declaration = JSON.parse(readFileSync(path.join(FIXTURE_THEMES, 'with-declaration', 'pecot-theme.json'), 'utf8')) as { pptx?: { eastAsianFont?: string } }
  const font = declaration.pptx?.eastAsianFont
  if (font === undefined) throw new Error('fixture テーマの宣言に pptx.eastAsianFont が無い')
  return font
}

function loadCases(): CaseFile {
  // eslint-disable-next-line no-restricted-syntax -- YAML parse 結果を既知の構造へ narrowing
  return parseYaml(readFileSync(XPATH_CASES, 'utf8')) as CaseFile
}

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

const isChromiumReady = await isBrowserReady()

describe.skipIf(!isChromiumReady)('CUJ 2: --force 再生成 + hyperlink 包括', () => {
  it('リンクのレイアウトにハイパーリンクを加え、`--force` で再生成してから変換すると、PPTX にリンクが反映される', async () => {
    await explains('ハイパーリンクの変換のテストです。リンクのレイアウトを加えて `--force` で再生成し、変換した場合に、PPTX に宣言した東アジア文字のフォントとリンク先が含まれ、画面切り替えの効果は含まれないことを確認します。')
    const itT0 = performance.now()
    // fixture テーマの link layout を直接書き込んで slides.md に include する。
    // cover layout は markdown 末尾の `[Spec](url)` を render しない（#506）。
    // YAML literal は配列 .join('\n') で組み立てる。値に YAML 特殊文字を入れる場合は yaml.stringify を使うこと。
    const linkFrontmatter = [
      '---',
      'layout: link',
      'heading: \'関連リソース\'',
      'cards:',
      '  - title: \'Spec\'',
      '    description: \'spec link\'',
      '    url: \'https://example.com\'',
      '  - title: \'Repo\'',
      '    description: \'repository link\'',
      '    url: \'https://example.org\'',
      '---',
      '',
    ].join('\n')
    const linkIncludeBlock = '\n---\nsrc: ./pages/link.md\n---\n'
    const { projectDirectory, pptxOut, created, recreated, cases } = givenStepSync('`--force` で再生成し、リンクのページを取り込んだデッキがある', () => {
      const projectDirectory = temporaryRoot('sample-cuj2')
      const pptxOut = temporaryRoot('cuj2.pptx')
      const themeSpec = createFixtureThemeSpec(temporaryRoot('theme-cuj2'))
      const created = runPecotv('create', ['slide', 'create', projectDirectory, '--theme', themeSpec])
      // `--force` の再生成は project 全体をテーマから作り直すので、リンクの fixture は再生成後に 1 回だけ書く。
      const recreated = runPecotv('create-force', ['slide', 'create', projectDirectory, '--theme', themeSpec, '--force'])
      const slidesMdPath = path.join(projectDirectory, 'slides.md')
      writeFileSync(path.join(projectDirectory, 'pages', 'link.md'), linkFrontmatter)
      writeFileSync(slidesMdPath, readFileSync(slidesMdPath, 'utf8') + linkIncludeBlock)
      // 期待結果は project 依存で固定できないため、xpath-cases.yml からは part glob / xpath / extract のみを取り、閾値はここで与える。
      return { projectDirectory, pptxOut, created, recreated, cases: loadCases() }
    })

    // --json で slide.convert.done event を確認する。
    const convert = await whenStep('slide convert で変換する', async () => {
      const convert = runPecotv('convert', ['slide', 'convert', projectDirectory, '--out', pptxOut, '--json'])
      await attachFile('変換した PPTX', pptxOut)
      return convert
    })
    thenStepSync('最初の create・--force の再生成・変換が成功し、done の event が出力される', () => {
      expect(created.status).toBe(0)
      expect(recreated.status).toBe(0)
      expect(convert.status).toBe(0)
      expect(lastEvent(convert.stdout, 'slide.convert.done')).toBeDefined()
    })

    // 以降 4 件はいずれも create → convert を通した最終出力に対する assert。
    // font-fix / hyperlink / transition は convert が内部で適用する。
    await thenStep('日本語テキストの East Asian フォントが、テーマの宣言（pptx.eastAsianFont）に置換される', async () => {
      const fontCase = cases.cases.find(c => c.id === 'east-asian-declared-font')
      if (fontCase === undefined) throw new Error('xpath-cases.yml に east-asian-declared-font が無い')
      const fontValues = await step('PPTX から East Asian フォントを抽出する', () =>
        extractFromPptx(
          pptxOut,
          fontCase.parts,
          fontCase.xpath.replace('{{eastAsianFont}}', () => declaredEastAsianFont()),
          fontCase.extract,
          cases.namespaces,
        ))
      expect(aggregateCount(fontValues)).toBeGreaterThanOrEqual(1)
    })

    await thenStep('link layout の url が、PPTX の rels に hyperlink の Target として入る', async () => {
      // 格納先は ppt/slides/_rels/slide*.xml.rels。named-hyperlink-rel-target-named ケースが rels の part を走査する。
      const relationshipTargetCase = cases.cases.find(c => c.id === 'named-hyperlink-rel-target-named')
      if (relationshipTargetCase === undefined) throw new Error('xpath-cases.yml に named-hyperlink-rel-target-named が無い')
      const relationshipTargets = await step('PPTX から hyperlink の Target を抽出する', () =>
        extractFromPptx(
          pptxOut,
          relationshipTargetCase.parts,
          relationshipTargetCase.xpath,
          relationshipTargetCase.extract,
          cases.namespaces,
        ))
      // extractFromPptx は ExtractedValue[] を返し、attr:Target なら value は string[]
      const flatUrls: string[] = []
      for (const v of relationshipTargets) {
        if (Array.isArray(v.value)) {
          for (const s of v.value) flatUrls.push(String(s))
        }
      }
      expect(flatUrls.some(u => u.startsWith('https://example.'))).toBe(true)
    })

    await thenStep('slide XML に a:hlinkClick が 1 件以上ある', async () => {
      // パイプラインの hyperlink の流れを rels Target + click count の 2 軸で守る。
      const hlinkClickCountCase = cases.cases.find(c => c.id === 'named-hyperlink-hlink-click-count')
      if (hlinkClickCountCase === undefined) throw new Error('xpath-cases.yml に named-hyperlink-hlink-click-count が無い')
      const hlinkClickValues = await step('PPTX から a:hlinkClick を抽出する', () =>
        extractFromPptx(
          pptxOut,
          hlinkClickCountCase.parts,
          hlinkClickCountCase.xpath,
          hlinkClickCountCase.extract,
          cases.namespaces,
        ))
      expect(aggregateCount(hlinkClickValues)).toBeGreaterThanOrEqual(1)
    })

    await thenStep('fade が既定のため、morph の画面切り替えが 0 件になる', async () => {
      // morph option 利用時は >0 になるが、本 CUJ は fade default で convert している。
      const transitionCase = cases.cases.find(c => c.id === 'transition-type-morph-presence')
      if (transitionCase === undefined) throw new Error('xpath-cases.yml に transition-type-morph-presence が無い')
      const transitionValues = await step('PPTX から morph の画面切り替えを抽出する', () =>
        extractFromPptx(
          pptxOut,
          transitionCase.parts,
          transitionCase.xpath,
          transitionCase.extract,
          cases.namespaces,
        ))
      expect(aggregateCount(transitionValues)).toBe(0)
    })

    thenStepSync('変換までの所要時間が上限に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(DURATION_CEILING_MS)
    })
  }, 660_000)
})
