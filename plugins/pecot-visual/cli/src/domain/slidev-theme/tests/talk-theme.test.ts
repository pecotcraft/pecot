/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てのみ */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { NodeThemeFiles } from '../../../infra/slidev-theme/fs.js'
import { ThemeResolveError, classifyTalkTheme, findTalkThemeDependency, resolveTalkTheme } from '../talk-theme.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

const state = { talk: '' }

beforeEach(() => {
  state.talk = mkdtempSync(path.join(tmpdir(), 'pecotv-talk-theme-'))
})

afterEach(() => {
  rmSync(state.talk, { recursive: true, force: true })
})

function writeTalk(slidesFrontmatter: string | undefined, dependencies: Readonly<Record<string, string>> | undefined): void {
  if (slidesFrontmatter !== undefined) {
    writeFileSync(path.join(state.talk, 'slides.md'), `---\n${slidesFrontmatter}\n---\n\n# 表紙\n`)
  }
  if (dependencies !== undefined) {
    writeFileSync(path.join(state.talk, 'package.json'), JSON.stringify({ name: 'talk', dependencies }))
  }
}

function linkRoot(name: string): string {
  const root = path.join(state.talk, 'node_modules', name)
  mkdirSync(root, { recursive: true })
  // テーマ root の実在は package.json が読めるかで見る（npm パッケージは必ず持つ）。
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }))
  return root
}

async function resolvedName(): Promise<string> {
  const result = await resolveTalkTheme(new NodeThemeFiles(), state.talk)
  return result.name
}

async function rejection(): Promise<ThemeResolveError> {
  try {
    await resolveTalkTheme(new NodeThemeFiles(), state.talk)
  }
  catch (error: unknown) {
    if (error instanceof ThemeResolveError) return error
    throw error
  }
  throw new Error('ThemeResolveError が投げられませんでした')
}

describe('resolveTalkTheme の名前の解決', () => {
  it('theme: がパッケージ名そのままの場合は、dependencies の同じ名前を使う', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`dependencies` に同じ名前がある場合に、名前・spec・テーマの dir が返り、`linked` が `true` になることを確認します。')
    const root = givenStepSync('パッケージ名どおりの theme: と依存、テーマの root を用意する', () => {
      writeTalk('theme: slidev-theme-acme', { 'slidev-theme-acme': 'git+https://example.com/o/acme.git#v1.0.0' })
      return linkRoot('slidev-theme-acme')
    })
    const resolved = await whenStep('テーマを解決する', () => resolveTalkTheme(new NodeThemeFiles(), state.talk))
    thenStepSync('名前・spec・テーマの root が解決され、linked が true になった結果を返す', () => {
      expect(resolved).toEqual({
        name: 'slidev-theme-acme',
        spec: 'git+https://example.com/o/acme.git#v1.0.0',
        directory: root,
        linked: true,
      })
    })
  })

  it('スコープ付きのテーマ名も、そのまま dependencies から探す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`@acme/slidev-theme-sample` のようにスコープ付きの名前の場合に、同じ名前の依存が見つかり、`linked` が `true` になることを確認します。')
    const root = givenStepSync('スコープ付きの theme: と依存、テーマの root を用意する', () => {
      writeTalk('theme: \'@acme/slidev-theme-sample\'', { '@acme/slidev-theme-sample': 'file:../tpl' })
      return linkRoot('@acme/slidev-theme-sample')
    })
    const resolved = await whenStep('スコープ付きのテーマを解決する', () => resolveTalkTheme(new NodeThemeFiles(), state.talk))
    thenStepSync('名前・spec・テーマの root が解決され、linked が true になった結果を返す', () => {
      expect(resolved).toEqual({
        name: '@acme/slidev-theme-sample',
        spec: 'file:../tpl',
        directory: root,
        linked: true,
      })
    })
  })

  it('短い名前は、@slidev/theme-<x> を最初に探す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。3 つの候補名がすべて依存にある場合は、`@slidev/theme-acme` が選ばれることを確認します。')
    givenStepSync('3 つの候補名の依存と、先頭の候補の root を用意する', () => {
      writeTalk('theme: acme', {
        '@slidev/theme-acme': 'file:../a',
        'slidev-theme-acme': 'file:../b',
        'acme': 'file:../c',
      })
      linkRoot('@slidev/theme-acme')
    })
    const result = await whenStep('テーマを解決する', () => resolveTalkTheme(new NodeThemeFiles(), state.talk))
    thenStepSync('先頭の候補の名前と spec が選ばれる', () => {
      expect(result.name).toBe('@slidev/theme-acme')
      expect(result.spec).toBe('file:../a')
    })
  })

  it('先頭の候補が無い短い名前は、次に slidev-theme-<x> を探す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`@slidev/theme-acme` が存在しない場合に `slidev-theme-acme` が選ばれることを確認します。')
    givenStepSync('slidev-theme-acme と acme の依存、slidev-theme-acme の root がある', () => {
      writeTalk('theme: acme', { 'slidev-theme-acme': 'file:../b', 'acme': 'file:../c' })
      linkRoot('slidev-theme-acme')
    })
    const first = await whenStep('先頭の候補が無い状態でテーマの名前を解決する', () => resolvedName())
    thenStepSync('slidev-theme-acme が選ばれる', () => {
      expect(first).toBe('slidev-theme-acme')
    })
  })

  it('先頭の 2 つの候補が無い短い名前は、最後に <x> を探す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`@slidev/theme-acme` と `slidev-theme-acme` が存在しない場合に `acme` が選ばれることを確認します。')
    givenStepSync('acme だけの依存と root がある', () => {
      writeTalk('theme: acme', { acme: 'file:../c' })
      linkRoot('acme')
    })
    const second = await whenStep('2 番目の候補も無い状態でテーマの名前を解決する', () => resolvedName())
    thenStepSync('acme が選ばれる', () => {
      expect(second).toBe('acme')
    })
  })
})

describe('resolveTalkTheme の上位の node_modules', () => {
  it('talk-dir の直下に存在しない場合は、上位の node_modules/<name> をテーマの root にする（linked: false）', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。テーマが上位の `node_modules` だけにある場合に、その dir が root になり、`linked` が `false` になることを確認します。')
    const { talk, root } = givenStepSync('上位の node_modules だけにテーマを置いた talk-dir がある', () => {
      const workspace = state.talk
      const deck = path.join(workspace, 'packages', 'deck')
      mkdirSync(deck, { recursive: true })
      writeFileSync(path.join(deck, 'slides.md'), '---\ntheme: default\n---\n')
      writeFileSync(path.join(deck, 'package.json'), JSON.stringify({ name: 'deck', dependencies: { '@slidev/theme-default': '*' } }))
      const themeRoot = path.join(workspace, 'node_modules', '@slidev', 'theme-default')
      mkdirSync(themeRoot, { recursive: true })
      writeFileSync(path.join(themeRoot, 'package.json'), '{"name":"@slidev/theme-default"}')
      return { talk: deck, root: themeRoot }
    })
    const result = await whenStep('talk-dir のテーマを解決する', () => resolveTalkTheme(new NodeThemeFiles(), talk))
    thenStepSync('名前・spec・上位の root が解決され、linked が false になった結果を返す', () => {
      expect(result).toEqual({ name: '@slidev/theme-default', spec: '*', directory: root, linked: false })
    })
  })

  it('talk-dir の直下と上位の両方に存在する場合は、直下を使う（linked: true）', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。同じテーマが両方の `node_modules` にある場合は、talk-dir 直下のものが選ばれ、`linked` が `true` になることを確認します。')
    const talk = givenStepSync('直下と上位の両方の node_modules に acme を置いた talk-dir がある', () => {
      const deck = path.join(state.talk, 'deck')
      mkdirSync(deck, { recursive: true })
      writeFileSync(path.join(deck, 'slides.md'), '---\ntheme: acme\n---\n')
      writeFileSync(path.join(deck, 'package.json'), JSON.stringify({ name: 'deck', dependencies: { acme: 'file:../acme' } }))
      for (const base of [state.talk, deck]) {
        mkdirSync(path.join(base, 'node_modules', 'acme'), { recursive: true })
        writeFileSync(path.join(base, 'node_modules', 'acme', 'package.json'), '{"name":"acme"}')
      }
      return deck
    })
    const result = await whenStep('talk-dir のテーマを解決する', () => resolveTalkTheme(new NodeThemeFiles(), talk))
    thenStepSync('talk-dir 直下の root が選ばれ、linked が true になる', () => {
      expect(result.directory).toBe(path.join(talk, 'node_modules', 'acme'))
      expect(result.linked).toBe(true)
    })
  })

  it('どの node_modules にも存在しない場合は、理由 theme-unlinked のエラーを返す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。どの `node_modules` にもテーマが存在しない場合に、理由 `theme-unlinked` のエラーが発生し、探した場所が含まれることを確認します。')
    givenStepSync('どの node_modules にもテーマの無い talk-dir がある', () => {
      const talk = path.join(state.talk, 'deck')
      mkdirSync(talk, { recursive: true })
      writeFileSync(path.join(talk, 'slides.md'), '---\ntheme: no-such-theme-anywhere-1344\n---\n')
      writeFileSync(path.join(talk, 'package.json'), JSON.stringify({ name: 'deck', dependencies: { 'no-such-theme-anywhere-1344': '*' } }))
      state.talk = talk
    })
    const error = await whenStep('見つからないテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(error.reason).toBe('theme-unlinked')
    })
    thenStepSync('上位の node_modules も探した旨を含むエラーメッセージになる', () => {
      expect(error.message).toContain('any parent node_modules')
    })
  })
})

describe('resolveTalkTheme の候補名とパス形式', () => {
  it('接頭辞付きの名前は、候補を 1 つだけにし、存在しない名前を並べない', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: slidev-theme-x` の場合に、エラーのメッセージに探した名前が `slidev-theme-x` だけ載り、接頭辞を重ねた名前が含まれないことを確認します。')
    givenStepSync('依存に無いテーマ slidev-theme-x を指定する', () => {
      writeTalk('theme: slidev-theme-x', { other: '1' })
    })
    const error = await whenStep('存在しないテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(error.reason).toBe('theme-unlinked')
    })
    thenStepSync('探した名前が 1 つだけで、接頭辞を重ねた名前が無い', () => {
      expect(error.message).toContain('searched names: slidev-theme-x)')
      expect(error.message).not.toContain('@slidev/theme-slidev-theme-x')
      expect(error.message).not.toContain('slidev-theme-slidev-theme-x')
    })
  })

  it('@ で始まる名前も、候補を 1 つだけにする', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: \'@pecot/missing\'` の場合に、エラーのメッセージに探した名前が `@pecot/missing` だけ載ることを確認します。')
    givenStepSync('依存に無いテーマ @pecot/missing を指定する', () => {
      writeTalk('theme: \'@pecot/missing\'', { other: '1' })
    })
    const error = await whenStep('存在しないスコープ付きテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('探した名前が 1 つだけになる', () => {
      expect(error.message).toContain('searched names: @pecot/missing)')
    })
  })

  it('短い名前の場合は、3 つの候補を順にメッセージへ載せる', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: x` の場合に、エラーのメッセージに探した名前が `@slidev/theme-x, slidev-theme-x, x` の順で載ることを確認します。')
    givenStepSync('依存に無い短い名前 x を指定する', () => {
      writeTalk('theme: x', { other: '1' })
    })
    const error = await whenStep('存在しない短い名前のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('探した名前が 3 つの候補の順に並ぶ', () => {
      expect(error.message).toContain('searched names: @slidev/theme-x, slidev-theme-x, x)')
    })
  })

  it.each(['./theme', '../theme', '/abs/theme', '@/theme', 'dir/theme'])(
    'パス形式の theme: %s は、パッケージ名として探さず、理由 theme-none のエラーを返す',
    async (theme) => {
      await explains(`talk-dir のテーマを解決する \`resolveTalkTheme\` のテストです。\`theme: ${theme}\` のようにパス形式の場合に、理由 \`theme-none\` のエラーが発生し、\`slide sync --theme\` の案内が含まれることを確認します。`)
      givenStepSync('パス形式の theme: と同名の依存を持つ talk-dir を用意する', () => {
        writeTalk(`theme: '${theme}'`, { [theme]: 'file:../x' })
      })
      const error = await whenStep('パス形式のテーマの解決を試み、エラーを受け取る', () => rejection())
      thenStepSync('理由が theme-none になる', () => {
        expect(error.reason).toBe('theme-none')
      })
      thenStepSync('パスと伝え、slide_sync の案内がある', () => {
        expect(error.message).toContain('is a path')
        expect(error.message).toContain('slide_sync with theme: <theme-spec>')
        expect(error.message).not.toContain('add the theme to dependencies')
      })
    },
  )

  it('スコープ付きの名前（@a/b）は、パス形式として扱わない', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: \'@pecot/theme\'` の場合に、パス形式と判定されず、パッケージ名 `@pecot/theme` として解決されることを確認します。')
    givenStepSync('@pecot/theme の依存と root を用意する', () => {
      writeTalk('theme: \'@pecot/theme\'', { '@pecot/theme': 'file:../x' })
      linkRoot('@pecot/theme')
    })
    const result = await whenStep('@pecot/theme を解決する', () => resolveTalkTheme(new NodeThemeFiles(), state.talk))
    thenStepSync('パッケージ名として解決される', () => {
      expect(result.name).toBe('@pecot/theme')
    })
  })
})

describe('resolveTalkTheme の失敗', () => {
  it('テーマの root が存在しない場合は、理由 theme-unlinked のエラーで、node-modules-only の同期を案内する', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`node_modules` にテーマが存在しない場合に、理由 `theme-unlinked` のエラーが発生し、`slide sync` の案内が含まれることを確認します。')
    givenStepSync('依存はあるが node_modules に root の無い talk-dir を用意する', () => {
      writeTalk('theme: slidev-theme-acme', { 'slidev-theme-acme': 'file:../acme' })
    })
    const error = await whenStep('root の無いテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(error.reason).toBe('theme-unlinked')
    })
    thenStepSync('同期の案内と探した root のパスを含むエラーメッセージになる', () => {
      expect(error.message).toContain(`slide_sync with dir: ${state.talk}, node_modules_only: true`)
      expect(error.message).toContain(path.join(state.talk, 'node_modules', 'slidev-theme-acme'))
    })
  })

  it('theme: の名前が dependencies に存在しない場合は、理由 theme-unlinked のエラーで、dependencies の確認を案内する', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`dependencies` に `acme` が存在しない場合は、理由 `theme-unlinked` のエラーが発生し、`dependencies` の確認を促すことを確認します。')
    givenStepSync('dependencies に acme の無い talk-dir を用意する', () => {
      writeTalk('theme: acme', { other: 'file:../other' })
    })
    const error = await whenStep('依存に無いテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(error.reason).toBe('theme-unlinked')
    })
    thenStepSync('dependencies の確認とテーマ名を含むエラーメッセージになる', () => {
      expect(error.message).toContain('dependencies')
      expect(error.message).toContain('acme')
    })
  })

  it('package.json が存在しない場合は、理由 theme-unlinked のエラーを返す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`package.json` が存在しない場合に、理由 `theme-unlinked` のエラーが発生し、メッセージに `package.json` が含まれることを確認します。')
    givenStepSync('package.json の無い talk-dir を用意する', () => {
      writeTalk('theme: acme', undefined)
    })
    const error = await whenStep('package.json の無い talk-dir のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(error.reason).toBe('theme-unlinked')
    })
    thenStepSync('メッセージに package.json がある', () => {
      expect(error.message).toContain('package.json')
    })
  })

  it('package.json が JSON として不正な場合は、理由 theme-unlinked のエラーで、読み込めない旨を示す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`package.json` が `{ broken` のように不正な場合に、理由 `theme-unlinked` のエラーが発生し、メッセージに `JSON` が含まれることを確認します。')
    givenStepSync('不正な package.json を持つ talk-dir がある', () => {
      writeTalk('theme: acme', undefined)
      writeFileSync(path.join(state.talk, 'package.json'), '{ broken')
    })
    const error = await whenStep('不正な package.json のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(error.reason).toBe('theme-unlinked')
    })
    thenStepSync('メッセージに JSON がある', () => {
      expect(error.message).toContain('JSON')
    })
  })

  it('theme: none で pecot-theme.json も存在しない場合は、理由 theme-none のエラーで、slide_sync の theme を案内する', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: none` で `pecot-theme.json` も存在しない場合は、理由 `theme-none` のエラーが発生し、`slide_sync` の `theme` の案内が含まれることを確認します。')
    givenStepSync('pecot-theme.json の無い theme: none の talk-dir を用意する', () => {
      writeTalk('theme: none', { 'slidev-theme-acme': 'file:../acme' })
    })
    const error = await whenStep('theme: none のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-none になる', () => {
      expect(error.reason).toBe('theme-none')
    })
    thenStepSync('slide_sync で theme を指定する案内を含むエラーメッセージになる', () => {
      expect(error.message).toContain('slide_sync with theme: <theme-spec>')
    })
  })

  it('slides.md に theme: が存在しない場合も、理由 theme-none のエラーを返す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。frontmatter に `theme:` が存在しない場合は、理由 `theme-none` のエラーが発生することを確認します。')
    givenStepSync('theme: の無い slides.md を置く', () => {
      writeTalk('title: 無題', {})
    })
    const error = await whenStep('theme: の無い talk-dir のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-none になる', () => {
      expect(error.reason).toBe('theme-none')
    })
  })

  it('slides.md が存在しない talk-dir も、理由 theme-none のエラーを返す', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`slides.md` が存在しない場合は、理由 `theme-none` のエラーが発生することを確認します。')
    givenStepSync('slides.md の無い talk-dir を用意する', () => {
      writeTalk(undefined, {})
    })
    const error = await whenStep('slides.md の無い talk-dir のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-none になる', () => {
      expect(error.reason).toBe('theme-none')
    })
  })

  it.each([
    { name: 'theme の配列が閉じていない', slides: '---\ntheme: [unclosed\n---\n', reason: 'must be sufficiently indented and end with a ]' },
    { name: 'theme の前の行の引用符が閉じていない', slides: '---\ntitle: "Sales\ntheme: acme\n---\n', reason: 'Missing closing "quote at line' },
    { name: '存在しないアンカーを参照している', slides: '---\ntitle: *none\ntheme: acme\n---\n', reason: 'Unresolved alias' },
    { name: 'frontmatter が項目の一覧ではない', slides: '---\n売上の報告\n---\n', reason: 'the frontmatter is not a YAML mapping' },
    { name: '閉じる --- が無い', slides: '---\ntheme: acme\n\n# 表紙\n', reason: 'the frontmatter has no closing ---' },
  ])('slides.md の誤り（$name）では、理由 theme-unreadable のエラーで slides.md の修正を案内し、slide_sync を案内しない', async ({ name, slides, reason }) => {
    await explains(`talk-dir のテーマを解決する \`resolveTalkTheme\` のテストです。\`slides.md\` で${name}場合に、理由 \`theme-unreadable\` のエラーが発生し、誤りの内容と \`slides.md\` の修正を案内することを確認します。`)
    givenStepSync('frontmatter に誤りのある slides.md がある', () => {
      writeTalk(undefined, { acme: 'file:../acme' })
      writeFileSync(path.join(state.talk, 'slides.md'), slides)
    })
    const error = await whenStep('テーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-unreadable になり、誤りの内容と slides.md の修正を案内する', () => {
      expect(error.reason).toBe('theme-unreadable')
      expect(error.message).toContain(reason)
      expect(error.message).toContain(`fix the YAML frontmatter of ${path.join(state.talk, 'slides.md')}`)
      expect(error.message).not.toContain('slide_sync')
    })
  })

  it('slides.md の誤りの行番号は、ファイルの先頭から数えた行番号になる', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`slides.md` の 3 行目の `theme` に誤りがある場合に、エラーの文の行番号が 3 になることを確認します。')
    givenStepSync('3 行目の theme に閉じる引用符が無い slides.md がある', () => {
      writeTalk('title: Sales\ntheme: "acme', {})
    })
    const error = await whenStep('テーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('エラーの文に、3 行目と記載される', () => {
      expect(error.message).toContain('at line 3,')
    })
  })

  it.each([
    { name: 'frontmatter が空の', slides: '---\n# コメントだけ\n---\n' },
    { name: '先頭の --- の次の行が空行で、本文が続く', slides: '---\n\n表紙の文\n\n---\n' },
    { name: '先頭の --- の次の行が空行で、閉じる --- が無い', slides: '---\n\n# 表紙\n' },
    { name: 'frontmatter の無い', slides: '# 表紙\n' },
  ])('$name slides.md は、誤りにせず、理由 theme-none のエラーを返す', async ({ name, slides }) => {
    await explains(`talk-dir のテーマを解決する \`resolveTalkTheme\` のテストです。${name} \`slides.md\` の場合に、YAML の誤りとは判断せず、理由 \`theme-none\` のエラーが発生することを確認します。`)
    givenStepSync('theme を記述していない slides.md がある', () => {
      writeFileSync(path.join(state.talk, 'slides.md'), slides)
    })
    const error = await whenStep('テーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-none になる', () => {
      expect(error.reason).toBe('theme-none')
    })
  })
})

describe('resolveTalkTheme: Slidev と同じ slides.md の読み取り', () => {
  it.each([
    { name: 'theme の次の行に YAML の誤りがある', slides: '---\ntheme: acme\ntitle: 売上: 前年比\n---\n' },
    { name: '先頭に BOM がある', slides: '\u{FEFF}---\ntheme: acme\n---\n' },
    { name: '--- の行の末尾に空白がある', slides: '--- \ntheme: acme\n---  \n' },
    { name: '改行が CRLF の', slides: '---\r\ntheme: acme\r\n---\r\n' },
    { name: '先頭の yaml のコードブロックに theme がある', slides: '```yaml\ntheme: acme\n```\n\n# 表紙\n' },
    { name: '先頭の --- の次の行が空行の', slides: '---\n\ntheme: acme\n---\n' },
  ])('$name slides.md でも、theme を読み取る', async ({ name, slides }) => {
    await explains(`talk-dir のテーマを解決する \`resolveTalkTheme\` のテストです。${name} \`slides.md\` の場合に、\`theme\` の \`acme\` を読み取ることを確認します。`)
    givenStepSync('theme: acme を記述した slides.md と、テーマの root がある', () => {
      writeTalk(undefined, { acme: 'file:../acme' })
      writeFileSync(path.join(state.talk, 'slides.md'), slides)
      linkRoot('acme')
    })
    const resolved = await whenStep('テーマを解決する', () => resolvedName())
    thenStepSync('acme を読み取る', () => {
      expect(resolved).toBe('acme')
    })
  })
})

describe('resolveTalkTheme: pecot-theme.json を持つ dir', () => {
  it('theme: none の dir 自身に pecot-theme.json が存在しても、テーマとして読まず、理由 theme-none のエラーで止める', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: none` の dir に `pecot-theme.json` がある場合は、理由 `theme-none` のエラーが発生し、テーマの dir だと伝える文が含まれることを確認します。')
    givenStepSync('theme: none の dir に pecot-theme.json がある', () => {
      writeTalk('theme: none', { 'unrelated-dependency': 'file:../x' })
      writeFileSync(path.join(state.talk, 'pecot-theme.json'), '{"schema":1}')
    })
    const error = await whenStep('テーマの dir 自身のテーマの解決を試み、エラーを受け取る', () => rejection())
    thenStepSync('理由が theme-none になる', () => {
      expect(error.reason).toBe('theme-none')
    })
    thenStepSync('テーマの dir だと伝え、移行の案内を出さない', () => {
      expect(error.message, 'テーマの dir だと伝えていない').toContain('it is a theme dir')
      expect(error.message, '移行の案内を出している').not.toContain('slide_sync with theme')
    })
  })

  it('theme: が名前付きの場合は、talk-dir に pecot-theme.json が存在しても、node_modules のテーマを使う', async () => {
    await explains('talk-dir のテーマを解決する `resolveTalkTheme` のテストです。`theme: acme` の talk-dir に `pecot-theme.json` がある場合でも、`node_modules` の `acme` が root として選ばれることを確認します。')
    const root = givenStepSync('名前付きの theme: と pecot-theme.json、node_modules の root がある', () => {
      writeTalk('theme: acme', { acme: 'file:../acme' })
      writeFileSync(path.join(state.talk, 'pecot-theme.json'), '{"schema":1}')
      return linkRoot('acme')
    })
    const result = await whenStep('名前付きのテーマを解決する', () => resolveTalkTheme(new NodeThemeFiles(), state.talk))
    thenStepSync('node_modules のテーマが選ばれる', () => {
      expect(result.directory).toBe(root)
    })
  })
})

describe('findTalkThemeDependency', () => {
  it('node_modules にテーマが存在しなくても、dependencies から名前と spec を返す', async () => {
    await explains('talk-dir の依存からテーマを探す `findTalkThemeDependency` のテストです。`theme: sample` で `node_modules` が存在しない場合でも、`slidev-theme-sample` と `file:../sample` が返ることを確認します。')
    givenStepSync('node_modules の無い talk-dir に theme: sample の依存を置く', () => {
      writeTalk('theme: sample', { 'slidev-theme-sample': 'file:../sample' })
    })
    const found = await whenStep('テーマの依存を探す', () => findTalkThemeDependency(new NodeThemeFiles(), state.talk))
    thenStepSync('見つかった依存の名前と spec を返す', () => {
      expect(found).toStrictEqual({
        name: 'slidev-theme-sample',
        spec: 'file:../sample',
      })
    })
  })

  it('theme: none と未指定の場合は、undefined を返す', async () => {
    await explains('talk-dir の依存からテーマを探す `findTalkThemeDependency` のテストです。`theme: none` の場合に、探すべき依存がなく `undefined` を返すことを確認します。')
    givenStepSync('theme: none の talk-dir を用意する', () => {
      writeTalk('theme: none', {})
    })
    const found = await whenStep('theme: none の依存を探す', () => findTalkThemeDependency(new NodeThemeFiles(), state.talk))
    thenStepSync('undefined になる', () => {
      expect(found).toBeUndefined()
    })
  })

  it('theme: に対応するパッケージが dependencies に存在しない場合は、理由 theme-unlinked のエラーを返す', async () => {
    await explains('talk-dir の依存からテーマを探す `findTalkThemeDependency` のテストです。`theme: sample` で `dependencies` に対応する名前が存在しない場合に、理由 `theme-unlinked` のエラーが発生することを確認します。')
    givenStepSync('対応する依存の無い talk-dir を用意する', () => {
      writeTalk('theme: sample', { other: '1.0.0' })
    })
    const failure = await whenStep('対応する依存の無いテーマを探し、エラーを受け取る', () => rejectionOf(findTalkThemeDependency(new NodeThemeFiles(), state.talk)))
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(failure).toMatchObject({ reason: 'theme-unlinked' })
    })
  })
})

async function classified(): Promise<string> {
  return await classifyTalkTheme(new NodeThemeFiles(), state.talk)
}

describe('classifyTalkTheme', () => {
  it('theme: がパッケージ名で dependencies に存在する場合は、migrated と判定する', async () => {
    await explains('talk-dir の種類を判定する `classifyTalkTheme` のテストです。`theme: sample` で `dependencies` に `slidev-theme-sample` がある場合に、`migrated`（移行済み）を返すことを確認します。')
    givenStepSync('theme: sample と slidev-theme-sample の依存を置く', () => {
      writeTalk('theme: sample', { 'slidev-theme-sample': 'file:../sample' })
    })
    const kind = await whenStep('talk-dir の種類を判定する', () => classified())
    thenStepSync('migrated になる', () => {
      expect(kind).toBe('migrated')
    })
  })

  it.each([['theme: none'], ['title: A'], ['theme: ./theme'], ['theme: ../theme'], ['theme: /abs/theme'], ['theme: local/theme']])(
    'pecot-theme.json が存在せず、frontmatter が「%s」の場合は、legacy と判定する',
    async (frontmatter) => {
      await explains(`talk-dir の種類を判定する \`classifyTalkTheme\` のテストです。\`pecot-theme.json\` が存在せず、frontmatter が \`${frontmatter}\` の場合に、\`legacy\`（移行前）を返すことを確認します。`)
      givenStepSync('pecot-theme.json の無い talk-dir に frontmatter を置く', () => {
        writeTalk(frontmatter, {})
      })
      const kind = await whenStep('talk-dir の種類を判定する', () => classified())
      thenStepSync('legacy になる', () => {
        expect(kind).toBe('legacy')
      })
    },
  )

  it('package.json が存在しない移行前の talk-dir も、legacy と判定する', async () => {
    await explains('talk-dir の種類を判定する `classifyTalkTheme` のテストです。`theme: none` で `package.json` が存在しない場合に、`legacy`（移行前）を返すことを確認します。')
    givenStepSync('package.json の無い theme: none の talk-dir を用意する', () => {
      writeTalk('theme: none', undefined)
    })
    const kind = await whenStep('package.json の無い talk-dir の種類を判定する', () => classified())
    thenStepSync('legacy になる', () => {
      expect(kind).toBe('legacy')
    })
  })

  it('theme: none で root に pecot-theme.json が存在する場合は、theme-root と判定する', async () => {
    await explains('talk-dir の種類を判定する `classifyTalkTheme` のテストです。`theme: none` の dir に `pecot-theme.json` がある場合に、テーマ自身の dir として `theme-root` を返すことを確認します。')
    givenStepSync('theme: none の dir に pecot-theme.json がある', () => {
      writeTalk('theme: none', {})
      writeFileSync(path.join(state.talk, 'pecot-theme.json'), '{}')
    })
    const kind = await whenStep('テーマ自身の dir の種類を判定する', () => classified())
    thenStepSync('theme-root になる', () => {
      expect(kind).toBe('theme-root')
    })
  })

  it('slides.md の YAML の誤りで theme: を読み取れない場合は、legacy と判定せず、理由 theme-unreadable のエラーで止める', async () => {
    await explains('talk-dir の種類を判定する `classifyTalkTheme` のテストです。`theme` の前の行の引用符が閉じていない場合に、移行前と判定せず、理由 `theme-unreadable` のエラーが発生することを確認します。')
    givenStepSync('theme の前の行の引用符が閉じていない talk-dir がある', () => {
      writeTalk('title: "Sales\ntheme: sample', { 'slidev-theme-sample': 'file:../sample' })
    })
    const failure = await whenStep('talk-dir の種類の判定を試み、エラーを受け取る', () => rejectionOf(classified()))
    thenStepSync('理由が theme-unreadable になる', () => {
      expect(failure).toMatchObject({ reason: 'theme-unreadable' })
    })
  })

  it('theme: が依存に存在しない場合は、理由 theme-unlinked のエラーで止める', async () => {
    await explains('talk-dir の種類を判定する `classifyTalkTheme` のテストです。`theme: sample` で `dependencies` に対応する名前が存在しない場合に、理由 `theme-unlinked` のエラーが発生することを確認します。')
    givenStepSync('対応する依存の無い talk-dir を用意する', () => {
      writeTalk('theme: sample', { other: '1.0.0' })
    })
    const failure = await whenStep('依存に無いテーマの種類の判定を試み、エラーを受け取る', () => rejectionOf(classified()))
    thenStepSync('理由が theme-unlinked になる', () => {
      expect(failure).toMatchObject({ reason: 'theme-unlinked' })
    })
  })
})
