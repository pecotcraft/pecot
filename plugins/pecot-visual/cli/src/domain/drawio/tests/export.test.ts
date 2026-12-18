// domain/drawio/export.ts のコンポーネントテスト。icon:// の data URI 置換（件数一致）、ルートの color-scheme light 固定、
// 元 XML の SHA-256 のルート属性への掲載（陳腐化検知の基準）を pin する。

import { describe, expect, it } from 'vitest'

import {
  SOURCE_HASH_ATTRIBUTE,
  collectIconReferences,
  computeSourceHash,
  embedSourceHash,
  forceLightColorScheme,
  readSourceHash,
  readSvgPixelSize,
  resolveIconsForExport,
  siblingPath,
} from '../export.js'
import type { IconResolver } from '../types.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

const SHA = 'a'.repeat(64)

// 例外が発生する関数を呼び、例外のメッセージを返す。例外が発生しない場合は undefined を返す。
function messageOfThrown(body: () => unknown): string | undefined {
  let message: string | undefined
  try {
    body()
  }
  catch (error: unknown) {
    message = error instanceof Error ? error.message : String(error)
  }
  return message
}

const ICON_XML = [
  '<mxfile><diagram><mxGraphModel><root>',
  '<mxCell id="a" style="shape=image;image=icon://science/brain-circuit#4f46e5;"/>',
  '<mxCell id="b" style="shape=image;image=icon://weather/cloud;"/>',
  '<mxCell id="c" style="shape=image;image=icon://science/brain-circuit#4f46e5;"/>',
  '</root></mxGraphModel></diagram></mxfile>',
].join('')

const resolveAll: IconResolver = (relativePath, color = 'none') =>
  `data:image/svg+xml,${Buffer.from(`${relativePath}/${color}`, 'utf8').toString('base64')}`

// eslint-disable-next-line unicorn/no-useless-undefined -- 戻り値型が undefined を含む
const resolveNone: IconResolver = () => undefined

describe('collectIconReferences', () => {
  it('icon:// の参照が重複している場合は、重複を残したまま、出現順に返す', async () => {
    await explains('draw.io の XML から `icon://` の参照を集める `collectIconReferences` のテストです。同じ参照を複数回含む XML を渡した場合に、重複を残したまま、出現した順に返すことを確認します。')
    const xml = givenStepSync('同じ icon:// の参照を複数回含む XML がある', () => ICON_XML)
    const references = whenStepSync('icon:// の参照を集める', () => collectIconReferences(xml))
    thenStepSync('重複を残したまま、出現順に参照を返す', () => {
      expect(references).toEqual([
        'icon://science/brain-circuit#4f46e5',
        'icon://weather/cloud',
        'icon://science/brain-circuit#4f46e5',
      ])
    })
  })

  it('icon:// を含まない XML では空配列を返す', async () => {
    await explains('draw.io の XML から `icon://` の参照を集める `collectIconReferences` のテストです。`icon://` を含まない XML を渡した場合に、空の配列を返すことを確認します。')
    const xml = givenStepSync('icon:// を含まない XML がある', () => '<mxfile><diagram/></mxfile>')
    const references = whenStepSync('icon:// の参照を集める', () => collectIconReferences(xml))
    thenStepSync('空の配列を返す', () => {
      expect(references).toEqual([])
    })
  })

  it('style 属性の外に書かれた icon:// の文字列は、参照として集めない', async () => {
    await explains('draw.io の XML から `icon://` の参照を集める `collectIconReferences` のテストです。`value` 属性のラベルの文章に `icon://` が書かれていても、`style` 属性の外にあるため、参照として集めないことを確認します。')
    const xml = givenStepSync('label の文章に icon:// を含む XML がある', () => '<mxfile><mxCell value="書式は image=icon://science/brain-circuit#4f46e5 です" style="rounded=0;"/></mxfile>')

    const references = whenStepSync('icon:// の参照を集める', () => collectIconReferences(xml))
    thenStepSync('空の配列を返す', () => {
      expect(references).toEqual([])
    })
  })
})

describe('resolveIconsForExport', () => {
  it('すべての icon:// を data URI に置き換え、置き換えた件数が元の XML の参照の件数と一致する', async () => {
    await explains('書き出し用に `icon://` を data URI へ置き換える `resolveIconsForExport` のテストです。すべての参照を解決できる場合に、`icon://` が 1 件も残らず、置き換えた件数が元の XML の参照の件数と一致することを確認します。')
    const xml = givenStepSync('すべて解決できる icon:// の参照を持つ XML がある', () => ICON_XML)
    const { xml: resolved, unresolved } = whenStepSync('すべての参照を解決して置き換える', () => resolveIconsForExport(xml, resolveAll))
    thenStepSync('未解決の参照が無く、icon:// が残らず、置き換えた件数が参照の件数と一致する', () => {
      expect(unresolved).toEqual([])
      expect(resolved).not.toContain('icon://')
      expect(resolved.match(/data:image\/svg\+xml,/g)).toHaveLength(collectIconReferences(xml).length)
    })
  })

  it('解決できない参照は、色の指定を含めたまま、重複を除いて返す', async () => {
    await explains('書き出し用に `icon://` を data URI へ置き換える `resolveIconsForExport` のテストです。どの参照も解決できない場合に、XML に `icon://` が残り、未解決の参照が色の指定付きで、重複なしに返ることを確認します。')
    const xmlInput = givenStepSync('どの参照も解決できない XML がある', () => ICON_XML)
    const { xml, unresolved } = whenStepSync('参照を解決して置き換える', () => resolveIconsForExport(xmlInput, resolveNone))
    thenStepSync('icon:// が残り、未解決の参照を色の指定付きで重複なしに返す', () => {
      expect(xml).toContain('icon://')
      expect(unresolved).toEqual(['icon://science/brain-circuit#4f46e5', 'icon://weather/cloud'])
    })
  })

  it('ラベルの文章に書かれた icon:// は、未解決の参照として扱わず、書き出しを止めない', async () => {
    await explains('書き出し用に `icon://` を data URI へ置き換える `resolveIconsForExport` のテストです。図の書式の説明として `value` 属性に `icon://` と書かれていても、未解決の参照に含まれないことを確認します。')
    // 図の書式説明として value 属性に icon:// と書いたテンプレ同梱図が、
    // 未解決 icon 扱いで公開ビルドを止めていた（誤検知のリグレッションの防止）。
    const xml = givenStepSync('label の文章に icon:// を含む XML がある', () => '<mxfile><mxCell value="image=icon://weather/name#FFF と書く" style="rounded=0;"/></mxfile>')

    const { unresolved } = whenStepSync('参照を解決して置き換える', () => resolveIconsForExport(xml, resolveNone))
    thenStepSync('未解決の参照が空になる', () => {
      expect(unresolved).toEqual([])
    })
  })

  it('解決済みの参照が、別の参照の先頭部分と同じ場合は、未解決の参照として扱わない', async () => {
    await explains('書き出し用に `icon://` を data URI へ置き換える `resolveIconsForExport` のテストです。`icon://weather/cloud` と `icon://weather/cloud-sun` のように、一方が他方の先頭部分である参照を両方解決できる場合に、未解決の参照が空になることを確認します。')
    // 部分文字列で判定すると、icon://weather/cloud が icon://weather/cloud-sun に誤ヒットする。
    // すると、解決済みの参照まで未解決になる。
    const xml = givenStepSync('一方が他方の先頭部分である 2 つの icon:// の参照を持つ XML がある', () => [
      '<mxfile>',
      '<mxCell style="image=icon://weather/cloud;"/>',
      '<mxCell style="image=icon://weather/cloud-sun;"/>',
      '</mxfile>',
    ].join(''))

    const { unresolved } = whenStepSync('参照を解決して置き換える', () => resolveIconsForExport(xml, resolveAll))
    thenStepSync('未解決の参照が空になる', () => {
      expect(unresolved).toEqual([])
    })
  })
})

describe('computeSourceHash', () => {
  it('同じ XML と同じ icon の内容からは、同じハッシュ値を返す', async () => {
    await explains('書き出し元のハッシュ値を求める `computeSourceHash` のテストです。同じ XML と同じ icon の内容を渡した場合に、同じハッシュ値を返すことを確認します。')
    const xml = givenStepSync('XML と、すべての icon を解決できる関数がある', () => ICON_XML)
    const hashes = whenStepSync('同じ入力のハッシュ値を 2 回求める', () => [
      computeSourceHash(xml, resolveAll),
      computeSourceHash(xml, resolveAll),
    ])
    thenStepSync('2 回のハッシュ値が同じになる', () => {
      expect(hashes[0]).toBe(hashes[1])
    })
  })

  it('XML が変わった場合は、ハッシュ値が変わる', async () => {
    await explains('書き出し元のハッシュ値を求める `computeSourceHash` のテストです。XML の末尾にコメントを追加した場合に、元の XML とは異なるハッシュ値を返すことを確認します。')
    const xml = givenStepSync('XML と、末尾にコメントを追加した XML がある', () => ICON_XML)
    const hashes = whenStepSync('元の XML と変更した XML のハッシュ値を求める', () => [
      computeSourceHash(xml, resolveAll),
      computeSourceHash(`${xml}<!-- edit -->`, resolveAll),
    ])
    thenStepSync('元と変更後のハッシュ値が異なる', () => {
      expect(hashes[0]).not.toBe(hashes[1])
    })
  })

  it('XML が同じでも icon の内容が変わった場合は、ハッシュ値が変わる', async () => {
    await explains('書き出し元のハッシュ値を求める `computeSourceHash` のテストです。XML が同じで、icon の解決結果だけが異なる場合に、異なるハッシュ値を返すことを確認します。')
    const xml = givenStepSync('XML と、icon の解決結果が違う 2 つの関数がある', () => ICON_XML)
    const hashes = whenStepSync('解決結果が違う 2 つの関数でハッシュ値を求める', () => {
      const changedCatalog: IconResolver = (relativePath, color) =>
        `${resolveAll(relativePath, color) ?? ''}-v2`
      return [
        computeSourceHash(xml, resolveAll),
        computeSourceHash(xml, changedCatalog),
      ]
    })
    thenStepSync('2 つのハッシュ値が異なる', () => {
      expect(hashes[0]).not.toBe(hashes[1])
    })
  })

  it('icon を解決できない場合でも、ハッシュ値を返す', async () => {
    await explains('書き出し元のハッシュ値を求める `computeSourceHash` のテストです。icon を 1 つも解決できない場合でも、例外を発生させず、64 桁の 16 進数のハッシュ値を返すことを確認します。')
    const xml = givenStepSync('icon を 1 つも解決できない状態の XML がある', () => ICON_XML)
    const hash = whenStepSync('ハッシュ値を求める', () => computeSourceHash(xml, resolveNone))
    thenStepSync('64 桁の 16 進数のハッシュ値を返す', () => {
      expect(hash).toMatch(/^[\da-f]{64}$/)
    })
  })
})

describe('forceLightColorScheme', () => {
  it('ルート要素の color-scheme が light dark の場合は、light に置き換える', async () => {
    await explains('SVG のルート要素の `color-scheme` を `light` に固定する `forceLightColorScheme` のテストです。ルート要素の `color-scheme` が `light dark` の場合に、`light` へ置き換え、ほかのスタイルを残すことを確認します。')
    const svg = givenStepSync('ルート要素の color-scheme が light dark の SVG がある', () => '<svg xmlns="http://www.w3.org/2000/svg" style="background: transparent; color-scheme: light dark;" width="10px"><g/></svg>')

    const result = whenStepSync('color-scheme を light に固定する', () => forceLightColorScheme(svg))

    thenStepSync('light に置き換え、ほかのスタイルを残す', () => {
      expect(result).toContain('color-scheme: light;')
      expect(result).not.toContain('light dark')
      expect(result).toContain('background: transparent;')
    })
  })

  it('style 属性があり、color-scheme がない場合は、color-scheme を追加する', async () => {
    await explains('SVG のルート要素の `color-scheme` を `light` に固定する `forceLightColorScheme` のテストです。ルート要素に `style` 属性があり、`color-scheme` がない場合に、既存のスタイルを残して `color-scheme: light` を追加することを確認します。')
    const svg = givenStepSync('style 属性があり、color-scheme がないルート要素の SVG がある', () => '<svg style="background: transparent;"><g/></svg>')
    const result = whenStepSync('color-scheme を light に固定する', () => forceLightColorScheme(svg))
    thenStepSync('既存のスタイルを残して color-scheme: light を追加する', () => {
      expect(result).toContain('color-scheme: light;')
      expect(result).toContain('background: transparent;')
    })
  })

  it('style 属性がない場合は、style 属性ごと追加する', async () => {
    await explains('SVG のルート要素の `color-scheme` を `light` に固定する `forceLightColorScheme` のテストです。ルート要素に `style` 属性がない場合に、`style="color-scheme: light;"` を属性ごと追加することを確認します。')
    const svg = givenStepSync('style 属性がないルート要素の SVG がある', () => '<svg width="10px"><g/></svg>')
    const result = whenStepSync('color-scheme を light に固定する', () => forceLightColorScheme(svg))
    thenStepSync('style 属性ごと追加する', () => {
      expect(result).toBe('<svg width="10px" style="color-scheme: light;"><g/></svg>')
    })
  })

  it('ルート要素以外の color-scheme は変更しない', async () => {
    await explains('SVG のルート要素の `color-scheme` を `light` に固定する `forceLightColorScheme` のテストです。子の `g` 要素にも `color-scheme: light dark` がある場合に、ルート要素だけを `light` に変更し、子の要素は変更しないことを確認します。')
    const svg = givenStepSync('ルート要素と子の要素の両方の color-scheme が light dark の SVG がある', () => '<svg style="color-scheme: light dark;"><g style="color-scheme: light dark;"/></svg>')

    const result = whenStepSync('ルート要素の color-scheme を light に固定する', () => forceLightColorScheme(svg))

    thenStepSync('ルート要素だけを light に変更し、子の要素は変更しない', () => {
      expect(result).toBe(
        '<svg style="color-scheme: light;"><g style="color-scheme: light dark;"/></svg>',
      )
    })
  })

  it('SVG のルート要素が存在しない場合は、例外が発生する', async () => {
    await explains('SVG のルート要素の `color-scheme` を `light` に固定する `forceLightColorScheme` のテストです。SVG のルート要素を含まない内容を渡した場合に、`no SVG root element in the exported content` の例外が発生することを確認します。')
    const content = givenStepSync('SVG のルート要素を含まない内容がある', () => '<html><body/></html>')
    const message = whenStepSync('color-scheme を light に固定する', () => messageOfThrown(() => forceLightColorScheme(content)))
    thenStepSync('no SVG root element in the exported content の例外が発生する', () => {
      expect(message).toMatch(/no SVG root element in the exported content/)
    })
  })

  it('自己終了タグのルート要素でも、/> を保ったまま style 属性を追加する', async () => {
    await explains('SVG のルート要素の `color-scheme` を `light` に固定する `forceLightColorScheme` のテストです。ルート要素が `<svg width="10px"/>` のような自己終了タグの場合に、`/>` を保ったまま `style` 属性を追加することを確認します。')
    const svg = givenStepSync('自己終了タグのルート要素の SVG がある', () => '<svg width="10px"/>')
    const result = whenStepSync('color-scheme を light に固定する', () => forceLightColorScheme(svg))
    thenStepSync('/> を保ったまま style 属性を追加する', () => {
      expect(result).toBe(
        '<svg width="10px" style="color-scheme: light;"/>',
      )
    })
  })
})

describe('embedSourceHash / readSourceHash', () => {
  it('ルート要素に SHA-256 の属性を追加し、同じ値を読み取れる', async () => {
    await explains('ルート要素へ書き出し元の SHA-256 を埋め込む `embedSourceHash` と、読み取る `readSourceHash` のテストです。ルート要素に属性を追加した場合に、属性が付き、`readSourceHash` で同じ値を読み取れることを確認します。')
    const svg = givenStepSync('属性のないルート要素の SVG がある', () => '<svg width="10px"><g/></svg>')
    const result = whenStepSync('ルート要素に SHA-256 を埋め込む', () => embedSourceHash(svg, SHA))
    thenStepSync('属性が付き、同じ値を読み取れる', () => {
      expect(result).toContain(`${SOURCE_HASH_ATTRIBUTE}="${SHA}"`)
      expect(readSourceHash(result)).toBe(SHA)
    })
  })

  it('SHA-256 の属性が既にある場合は、重複させず、新しい値に置き換える', async () => {
    await explains('ルート要素へ書き出し元の SHA-256 を埋め込む `embedSourceHash` のテストです。埋め込み済みの SVG に別の値を埋め込んだ場合に、属性は 1 つだけになり、新しい値を読み取れることを確認します。')
    const svg = givenStepSync('属性のないルート要素の SVG がある', () => '<svg width="10px"><g/></svg>')
    const twice = whenStepSync('SHA-256 を 2 回埋め込む', () => {
      const once = embedSourceHash(svg, SHA)
      return embedSourceHash(once, 'b'.repeat(64))
    })
    thenStepSync('属性は 1 つだけで、新しい値を読み取れる', () => {
      expect(twice.split(SOURCE_HASH_ATTRIBUTE)).toHaveLength(2)
      expect(readSourceHash(twice)).toBe('b'.repeat(64))
    })
  })

  it('SHA-256 の属性がない SVG からは、undefined を返す', async () => {
    await explains('SVG のルート要素から書き出し元の SHA-256 を読み取る `readSourceHash` のテストです。属性を持たない SVG を渡した場合に、`undefined` を返すことを確認します。')
    const svg = givenStepSync('SHA-256 の属性を持たない SVG がある', () => '<svg><g/></svg>')
    const hash = whenStepSync('SHA-256 を読み取る', () => readSourceHash(svg))
    thenStepSync('undefined を返す', () => {
      expect(hash).toBeUndefined()
    })
  })

  it('自己終了タグのルート要素でも、/> を保ったまま SHA-256 の属性を埋め込む', async () => {
    await explains('ルート要素へ書き出し元の SHA-256 を埋め込む `embedSourceHash` のテストです。ルート要素が自己終了タグの場合に、`/>` を保ったまま属性を追加し、同じ値を読み取れることを確認します。')
    const svg = givenStepSync('自己終了タグのルート要素の SVG がある', () => '<svg width="10px"/>')
    const result = whenStepSync('ルート要素に SHA-256 を埋め込む', () => embedSourceHash(svg, SHA))
    thenStepSync('/> を保ったまま属性を追加し、同じ値を読み取れる', () => {
      expect(result).toBe(`<svg width="10px" ${SOURCE_HASH_ATTRIBUTE}="${SHA}"/>`)
      expect(readSourceHash(result)).toBe(SHA)
    })
  })

  it('color-scheme の固定と SHA-256 の埋め込みを続けて行っても、両方の属性がルート要素に残る', async () => {
    await explains('`forceLightColorScheme` と `embedSourceHash` を続けて呼び出すテストです。`color-scheme: light` の固定と SHA-256 の埋め込みを両方行った場合に、どちらの内容もルート要素に残ることを確認します。')
    const svg = givenStepSync('color-scheme が light dark のルート要素の SVG がある', () => '<svg style="color-scheme: light dark;"><g/></svg>')

    const baked = whenStepSync('color-scheme の固定と SHA-256 の埋め込みを続けて行う', () => embedSourceHash(forceLightColorScheme(svg), SHA))

    thenStepSync('color-scheme: light と SHA-256 の両方がルート要素に残る', () => {
      expect(baked).toContain('color-scheme: light;')
      expect(readSourceHash(baked)).toBe(SHA)
    })
  })
})

describe('readSvgPixelSize', () => {
  it('px 付きの width と height を、数値として返す', async () => {
    await explains('SVG のルート要素の大きさを読み取る `readSvgPixelSize` のテストです。draw.io のエディタが出力する `201px` や `121.5px` のような単位付きの値を、数値の `width` と `height` として返すことを確認します。')
    const svg = givenStepSync('単位付きの width と height を持つ SVG がある', () => '<svg xmlns="http://www.w3.org/2000/svg" style="color-scheme: light;" width="201px" height="121.5px" viewBox="-0.5 -0.5 201 121"><g/></svg>')

    const size = whenStepSync('大きさを読み取る', () => readSvgPixelSize(svg))
    thenStepSync('数値の width と height を返す', () => {
      expect(size).toEqual({ width: 201, height: 121.5 })
    })
  })

  it('単位がない値は、px として扱う', async () => {
    await explains('SVG のルート要素の大きさを読み取る `readSvgPixelSize` のテストです。`width="40"` のように単位がない値を、px の数値として返すことを確認します。')
    const svg = givenStepSync('単位のない width と height を持つ SVG がある', () => '<svg width="40" height="30"/>')
    const size = whenStepSync('大きさを読み取る', () => readSvgPixelSize(svg))
    thenStepSync('px の数値として返す', () => {
      expect(size).toEqual({ width: 40, height: 30 })
    })
  })

  it('ルート要素以外の width と height は、読み取らない', async () => {
    await explains('SVG のルート要素の大きさを読み取る `readSvgPixelSize` のテストです。子の要素に `width` と `height` がある場合に、ルート要素の値だけを返すことを確認します。')
    const svg = givenStepSync('子の要素にも width と height を持つ SVG がある', () => '<svg width="10px" height="20px"><rect width="999" height="999"/></svg>')

    const size = whenStepSync('大きさを読み取る', () => readSvgPixelSize(svg))
    thenStepSync('ルート要素の値だけを返す', () => {
      expect(size).toEqual({ width: 10, height: 20 })
    })
  })

  it('width が存在しない場合は、既定の A4 の大きさにせず、例外が発生する', async () => {
    await explains('SVG のルート要素の大きさを読み取る `readSvgPixelSize` のテストです。`width` がない場合に、既定の A4 の大きさで出力せず、`SVG root element has no width attribute` の例外が発生することを確認します。')
    const svg = givenStepSync('width のない SVG がある', () => '<svg stroke-width="2" height="30px"/>')
    const message = whenStepSync('大きさを読み取る', () => messageOfThrown(() => readSvgPixelSize(svg)))
    thenStepSync('SVG root element has no width attribute の例外が発生する', () => {
      expect(message).toMatch(/SVG root element has no width attribute/)
    })
  })

  it('height が存在しない場合は、例外が発生する', async () => {
    await explains('SVG のルート要素の大きさを読み取る `readSvgPixelSize` のテストです。`height` がない場合に、`SVG root element has no height attribute` の例外が発生することを確認します。')
    const svg = givenStepSync('height のない SVG がある', () => '<svg width="30px"/>')
    const message = whenStepSync('大きさを読み取る', () => messageOfThrown(() => readSvgPixelSize(svg)))
    thenStepSync('SVG root element has no height attribute の例外が発生する', () => {
      expect(message).toMatch(/SVG root element has no height attribute/)
    })
  })

  it.each(['100%', '10pt', '5mm', '0px', 'auto', '1.2.3px'])('px 以外の単位や 0 の値（%s）の場合は、例外が発生する', async (value) => {
    await explains(`SVG のルート要素の大きさを読み取る \`readSvgPixelSize\` のテストです。\`width\` が \`${value}\` の場合に、正の px の値ではないとして、\`is not a positive px value\` の例外が発生することを確認します。`)
    const svg = givenStepSync('px 以外の単位か 0 の width を持つ SVG がある', () => `<svg width="${value}" height="30px"/>`)
    const message = whenStepSync('大きさを読み取る', () => messageOfThrown(() => readSvgPixelSize(svg)))
    thenStepSync('is not a positive px value の例外が発生する', () => {
      expect(message).toMatch(/is not a positive px value/)
    })
  })

  it('SVG のルート要素が存在しない場合は、例外が発生する', async () => {
    await explains('SVG のルート要素の大きさを読み取る `readSvgPixelSize` のテストです。SVG のルート要素を含まない内容を渡した場合に、`no SVG root element in the exported content` の例外が発生することを確認します。')
    const content = givenStepSync('SVG のルート要素を含まない内容がある', () => '<html/>')
    const message = whenStepSync('大きさを読み取る', () => messageOfThrown(() => readSvgPixelSize(content)))
    thenStepSync('no SVG root element in the exported content の例外が発生する', () => {
      expect(message).toMatch(/no SVG root element in the exported content/)
    })
  })
})

describe('siblingPath', () => {
  it('拡張子がある場合は、最後の拡張子を置き換える', async () => {
    await explains('同じ場所に別の拡張子のパスを作成する `siblingPath` のテストです。`diagram.svg` のようなパスと `.pdf` を渡した場合に、最後の拡張子を置き換えたパスを返すことを確認します。')
    const original = givenStepSync('パス /work/out/diagram.svg と拡張子 .pdf がある', () => '/work/out/diagram.svg')
    const result = whenStepSync('同じ場所の別の拡張子のパスを作成する', () => siblingPath(original, '.pdf'))
    thenStepSync('最後の拡張子を置き換えたパスを返す', () => {
      expect(result).toBe('/work/out/diagram.pdf')
    })
  })

  it('拡張子が複数ある場合は、末尾の拡張子だけを置き換える', async () => {
    await explains('同じ場所に別の拡張子のパスを作成する `siblingPath` のテストです。`diagram.drawio.svg` のように拡張子が複数ある場合に、末尾の拡張子だけを置き換えることを確認します。')
    const paths = givenStepSync('拡張子が複数ある 2 つのパスがある', () => ({ svg: '/work/out/diagram.drawio.svg', html: '/work/out/diagram.drawio.html' }))
    const results = whenStepSync('同じ場所の別の拡張子のパスを作成する', () => ({
      svg: siblingPath(paths.svg, '.pdf'),
      html: siblingPath(paths.html, '.png'),
    }))
    thenStepSync('末尾の拡張子だけを置き換えたパスを返す', () => {
      expect(results.svg).toBe('/work/out/diagram.drawio.pdf')
      expect(results.html).toBe('/work/out/diagram.drawio.png')
    })
  })

  it('ファイル名が拡張子だけの場合は、置き換えず、拡張子を追加する', async () => {
    await explains('同じ場所に別の拡張子のパスを作成する `siblingPath` のテストです。ファイル名が `.svg` だけの場合に、置き換えず、末尾に `.pdf` を追加することを確認します。')
    const original = givenStepSync('パス /work/out/.svg と拡張子 .pdf がある', () => '/work/out/.svg')
    const result = whenStepSync('同じ場所の別の拡張子のパスを作成する', () => siblingPath(original, '.pdf'))
    thenStepSync('置き換えず、末尾に拡張子を追加したパスを返す', () => {
      expect(result).toBe('/work/out/.svg.pdf')
    })
  })

  it('ファイル名に拡張子がない場合は、拡張子を追加する', async () => {
    await explains('同じ場所に別の拡張子のパスを作成する `siblingPath` のテストです。ファイル名に拡張子がない場合に、末尾に `.pdf` を追加することを確認します。')
    const original = givenStepSync('パス /work/out/diagram と拡張子 .pdf がある', () => '/work/out/diagram')
    const result = whenStepSync('同じ場所の別の拡張子のパスを作成する', () => siblingPath(original, '.pdf'))
    thenStepSync('末尾に拡張子を追加したパスを返す', () => {
      expect(result).toBe('/work/out/diagram.pdf')
    })
  })
})
