/**
@module-tag component
*/
// @xmldom/xmldom + xpath を本物として動作させる integration test。モック禁止。

import { describe, expect, it } from 'vitest'

import { XmldomXmlEngine } from '../../../src/infra/pptx-ooxml/xml-engine.js'
import { NS_DRAWINGML, NS_MARKUP_COMPATIBILITY, NS_OFFICE_RELATIONSHIPS, NS_POWERPOINT_2010, NS_POWERPOINT_2015_09, NS_PRESENTATIONML } from '../../../src/domain/_shared/ooxml-uris.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

const SAMPLE_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"',
  ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">',
  '  <p:cSld>',
  '    <p:spTree>',
  '      <a:r><a:rPr lang="en-US"/><a:t>Hello</a:t></a:r>',
  '      <a:r><a:rPr lang="en-US"/><a:t>こんにちは</a:t></a:r>',
  '    </p:spTree>',
  '  </p:cSld>',
  '  <mc:AlternateContent><mc:Choice/></mc:AlternateContent>',
  '</p:sld>',
].join('\n')

const NS_MAP: Readonly<Record<string, string>> = {
  a: NS_DRAWINGML,
  p: NS_PRESENTATIONML,
  mc: NS_MARKUP_COMPATIBILITY,
  p14: NS_POWERPOINT_2010,
  p159: NS_POWERPOINT_2015_09,
}

describe('XmldomXmlEngine', () => {
  it('parse・selectNodes・setAttr・serialize の順に呼ぶと、変更した属性が出力に反映される', async () => {
    await explains('`XmldomXmlEngine` の属性の更新のテストです。`a:rPr` の 2 件に `setAttr` で `lang="ja-JP"` を設定して `serialize` した場合に、出力に `lang="ja-JP"` がちょうど 2 回含まれることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('サンプルの XML が parse されている', () => engine.parse(Buffer.from(SAMPLE_XML, 'utf8')))
    const result = whenStepSync('a:rPr の lang を ja-JP にして serialize する', () => {
      const rPrNodes = document.selectNodes('//a:rPr', NS_MAP)
      for (const node of rPrNodes) {
        node.setAttr('lang', 'ja-JP')
      }
      return { count: rPrNodes.length, out: engine.serialize(document).toString('utf8') }
    })
    thenStepSync('a:rPr の 2 件に lang="ja-JP" が出力されている', () => {
      expect(result.count).toBe(2)
      const matches = result.out.match(/lang="ja-JP"/g)
      expect(matches).not.toBeNull()
      expect(matches?.length).toBe(2)
    })
  })

  it('selectNodes は、名前空間付きの XPath を解釈して該当するノードを返す', async () => {
    await explains('`XmldomXmlEngine` の XPath のテストです。`//a:t` が 2 件、`//mc:AlternateContent` が 1 件のノードを返すことを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('サンプルの XML が parse されている', () => engine.parse(Buffer.from(SAMPLE_XML, 'utf8')))
    const found = whenStepSync('a:t と mc:AlternateContent を選ぶ', () => ({
      tNodes: document.selectNodes('//a:t', NS_MAP),
      altContent: document.selectNodes('//mc:AlternateContent', NS_MAP),
    }))
    thenStepSync('ノードが種類ごとの件数で見つかる', () => {
      expect(found.tNodes.length).toBe(2)
      expect(found.altContent.length).toBe(1)
    })
  })

  it('nsMap を省略すると、名前空間なしの XPath で一致する 2 件のノードを返す', async () => {
    await explains('名前空間を指定しない XPath のテストです。`nsMap` を省略して `//a` を実行した場合に、一致する 2 件のノードが返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('a を 2 つ持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a/><a/><b/></root>', 'utf8')))
    const aNodes = whenStepSync('nsMap なしで //a を選ぶ', () => document.selectNodes('//a'))
    thenStepSync('a のノードが 2 件見つかる', () => {
      expect(aNodes.length).toBe(2)
    })
  })

  it('serialize の出力は、XML 宣言と standalone="yes" から始まる', async () => {
    await explains('`XmldomXmlEngine` の `serialize` のテストです。宣言のない `<root/>` を出力した場合に、`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` から始まることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('宣言のない XML が parse されている', () => engine.parse(Buffer.from('<root/>', 'utf8')))
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('出力が XML 宣言で始まる', () => {
      expect(out.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true)
    })
  })

  it('元の XML に standalone がなくても、serialize の出力には standalone="yes" を付ける', async () => {
    await explains('`XmldomXmlEngine` の `serialize` のテストです。`standalone` のない XML 宣言を持つ入力を出力した場合に、`standalone="yes"` 付きの宣言になり、`<root/>` が保たれることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('standalone のない宣言を持つ XML が parse されている', () => engine.parse(Buffer.from('<?xml version="1.0" encoding="UTF-8"?><root/>', 'utf8')))
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('出力が standalone つきの宣言で始まり、root を含む', () => {
      expect(out.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true)
      expect(out).toContain('<root/>')
    })
  })

  it('setText を呼び出すと、要素のテキストを書き換える', async () => {
    await explains('`setText` のテストです。`a:t` の 1 件目のテキストを `置換後` へ書き換えた場合に、出力に `置換後` が含まれ、元の `Hello` が含まれないことを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('サンプルの XML が parse されている', () => engine.parse(Buffer.from(SAMPLE_XML, 'utf8')))
    const result = whenStepSync('1 件目の a:t のテキストを置換後にして serialize する', () => {
      const tNodes = document.selectNodes('//a:t', NS_MAP)
      tNodes[0]?.setText('置換後')
      return { count: tNodes.length, out: engine.serialize(document).toString('utf8') }
    })
    thenStepSync('出力に置換後の文字列があり、元の Hello が無い', () => {
      expect(result.count).toBe(2)
      expect(result.out).toContain('置換後')
      expect(result.out).not.toContain('Hello')
    })
  })

  it('remove を呼び出すと、要素を削除する', async () => {
    await explains('`remove` のテストです。`mc:AlternateContent` を `remove` した場合に、出力に `AlternateContent` が含まれないことを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('サンプルの XML が parse されている', () => engine.parse(Buffer.from(SAMPLE_XML, 'utf8')))
    const result = whenStepSync('mc:AlternateContent を削除して serialize する', () => {
      const altContent = document.selectNodes('//mc:AlternateContent', NS_MAP)
      altContent[0]?.remove()
      return { count: altContent.length, out: engine.serialize(document).toString('utf8') }
    })
    thenStepSync('出力に AlternateContent が残っていない', () => {
      expect(result.count).toBe(1)
      expect(result.out).not.toContain('AlternateContent')
    })
  })

  it('replaceWithXml は、要素を XML として展開して置き換え、テキストとしてエスケープしない', async () => {
    await explains('`replaceWithXml` のテストです。`mc:AlternateContent` を別の XML の断片へ置き換えた場合に、出力に `p14:dur="500"` が含まれ、`&lt;` のようなエスケープはされないことを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('サンプルの XML が parse されている', () => engine.parse(Buffer.from(SAMPLE_XML, 'utf8')))
    const fragment = `<mc:AlternateContent xmlns:mc="${NS_MARKUP_COMPATIBILITY}">`
      + `<mc:Choice xmlns:p14="${NS_POWERPOINT_2010}" Requires="p14">`
      + `<p:transition xmlns:p="${NS_PRESENTATIONML}" p14:dur="500">`
      + '<p:fade/>'
      + '</p:transition>'
      + '</mc:Choice>'
      + '</mc:AlternateContent>'
    const result = whenStepSync('mc:AlternateContent を transition の断片に置き換えて serialize する', () => {
      const altContent = document.selectNodes('//mc:AlternateContent', NS_MAP)
      altContent[0]?.replaceWithXml(fragment)
      return { count: altContent.length, out: engine.serialize(document).toString('utf8') }
    })
    thenStepSync('出力に p14:dur があり、断片がエスケープされていない', () => {
      expect(result.count).toBe(1)
      expect(result.out).toContain('p14:dur="500"')
      expect(result.out).not.toContain('&lt;p:transition')
    })
  })

  it('replaceWithXml に、ルート要素を持たない断片を渡すと、例外が発生する', async () => {
    await explains('`replaceWithXml` のテストです。コメントだけの断片 `<!-- comment only -->` を渡した場合に、例外が発生することを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('a を持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a/></root>', 'utf8')))
    const aNodes = whenStepSync('a を選ぶ', () => document.selectNodes('//a'))
    thenStepSync('コメントだけの断片で置き換えると例外になる', () => {
      expect(() => {
        aNodes[0]?.replaceWithXml('<!-- comment only -->')
      }).toThrow()
    })
  })

  it('serialize に、別のエンジンが作成した document を渡すと、TypeError が発生する', async () => {
    await explains('`serialize` の入力の検証のテストです。`XmldomXmlEngine` が作成していない document を渡した場合に、`TypeError` が発生することを確認します。')
    const engine = new XmldomXmlEngine()
    const fakeDocument = givenStepSync('別のエンジンが作ったことにする document のテストダブルがある', () => ({
      selectNodes: (): readonly never[] => [],
      appendChildXml: (): void => undefined,
    }))
    const rejected = await whenStep('document のテストダブルを serialize する', async () => await rejectionOf(Promise.try(() => engine.serialize(fakeDocument))))
    thenStepSync('TypeError が発生する', () => {
      expect(rejected).toBeInstanceOf(TypeError)
    })
  })

  it('selectNodes は、要素以外のノード（属性ノードなど）を返さない', async () => {
    await explains('`selectNodes` の戻り値のテストです。属性ノードを指す `//@x` を実行した場合に、要素だけを返す実装のため、空の配列が返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('x 属性を持つ XML が parse されている', () => engine.parse(Buffer.from('<root x="1"><a x="2"/></root>', 'utf8')))
    // 属性ノードを XPath で問い合わせると libxml は Attribute を返す。
    // 我々の selectNodes は Element だけを wrap するため空配列になる。
    const attributes = whenStepSync('属性ノードを指す //@x を選ぶ', () => document.selectNodes('//@x'))
    thenStepSync('属性ノードが返らない', () => {
      expect(attributes.length).toBe(0)
    })
  })

  it('ノードに対する selectNodes は、そのノードを起点にした相対パスの XPath を解釈する', async () => {
    await explains('`XmlNode` の `selectNodes` のテストです。`nsMap` を指定した場合と省略した場合のどちらでも、ノードを起点にした相対パスで、一致する 2 件のノードが返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('サンプルの XML が parse されている', () => engine.parse(Buffer.from(SAMPLE_XML, 'utf8')))
    const found = givenStepSync('p:sld を起点に nsMap ありの相対パスが選ばれている', () => {
      const [sld] = document.selectNodes('/p:sld', NS_MAP)
      return { sld, rs: sld?.selectNodes('.//a:r', NS_MAP) ?? [] }
    })
    const relative = whenStepSync('名前空間のない XML で nsMap なしの相対パスを選ぶ', () => {
      const noNs = engine.parse(Buffer.from('<root><x><y/><y/></x></root>', 'utf8'))
      const [x] = noNs.selectNodes('/root/x')
      return x?.selectNodes('./y')
    })
    thenStepSync('相対パスで見つかるノードが 2 件になる', () => {
      expect(found.sld).toBeDefined()
      expect(found.rs.length).toBe(2)
      expect(relative?.length).toBe(2)
    })
  })

  it('getAttr は、名前空間のない属性をローカル名で返し、設定されていなければ undefined を返す', async () => {
    await explains('`getAttr` のテストです。`id="42"` を持つ要素に対して `id` を指定した場合に `42` が返り、存在しない属性を指定した場合に `undefined` が返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('id 属性を持つ要素の XML が parse されている', () => engine.parse(Buffer.from('<root><foo id="42"/></root>', 'utf8')))
    const attributes = whenStepSync('id と存在しない属性を取得する', () => {
      const [foo] = document.selectNodes('//foo')
      return { id: foo?.getAttr('id'), missing: foo?.getAttr('missing') }
    })
    thenStepSync('属性の id が 42 になり、存在しない属性が undefined になる', () => {
      expect(attributes.id).toBe('42')
      expect(attributes.missing).toBeUndefined()
    })
  })

  it('getAttr は、prefix:localName の形で名前空間付きの属性を取得する', async () => {
    await explains('`getAttr` のテストです。`r:id` と `other:id` を指定した場合にそれぞれの値が返り、存在しない prefix や一致しない prefix を指定した場合に `undefined` が返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const xml = `<root xmlns:r="${NS_OFFICE_RELATIONSHIPS}" xmlns:other="urn:other">`
      + '<foo r:id="rId1" other:id="other-id"/>'
      + '</root>'
    const document = givenStepSync('名前空間付きの属性を持つ XML が parse されている', () => engine.parse(Buffer.from(xml, 'utf8')))
    const attributes = whenStepSync('prefix 付きの属性を取得する', () => {
      const [foo] = document.selectNodes('//foo')
      return {
        relationship: foo?.getAttr('r:id'),
        other: foo?.getAttr('other:id'),
        noLocalName: foo?.getAttr('xx:nope'),
        noPrefix: foo?.getAttr('xx:id'),
      }
    })
    thenStepSync('prefix ごとの属性値が返り、一致しない指定が undefined になる', () => {
      expect(attributes.relationship).toBe('rId1')
      expect(attributes.other).toBe('other-id')
      // localName が無い prefix
      expect(attributes.noLocalName).toBeUndefined()
      // prefix が一致しない localName
      expect(attributes.noPrefix).toBeUndefined()
    })
  })

  it('text と setText は、テキストだけの要素の値を取得し、書き換えられる', async () => {
    await explains('`text` と `setText` のテストです。`old` を持つ要素の `text` が `old` を返し、`setText` で `new` に書き換えた後の `text` が `new` を返すことを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('テキストが old の要素を持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a:t xmlns:a="urn:a">old</a:t></root>', 'utf8')))
    const [t] = givenStepSync('a:t が選ばれている', () => document.selectNodes('//a:t', { a: 'urn:a' }))
    const before = givenStepSync('書き換え前のテキストが取得されている', () => t?.text())
    givenStepSync('テキストが new に書き換えられている', () => {
      t?.setText('new')
    })
    const after = whenStepSync('書き換え後のテキストを取得する', () => t?.text())
    thenStepSync('書き換えの前後でテキストが old から new に変わる', () => {
      expect(before).toBe('old')
      expect(after).toBe('new')
    })
  })

  it('ノードに対する appendChildXml は、自身の子として末尾に新しい要素を追加する', async () => {
    await explains('`XmlNode` の `appendChildXml` のテストです。`parent` に 2 つの `child` を続けて追加した場合に、出力にどちらの要素も含まれることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('parent を持つ XML が parse されている', () => engine.parse(Buffer.from('<root><parent/></root>', 'utf8')))
    givenStepSync('parent に child が 2 つ続けて追加されている', () => {
      const [parent] = document.selectNodes('//parent')
      parent?.appendChildXml('<child id="1"/>')
      parent?.appendChildXml('<child id="2"/>')
    })
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('2 つの child が出力にある', () => {
      expect(out).toContain('<child id="1"/>')
      expect(out).toContain('<child id="2"/>')
    })
  })

  it('ノードに対する appendChildXml に、不正な断片を渡すと、例外が発生する', async () => {
    await explains('`XmlNode` の `appendChildXml` のテストです。コメントだけの断片を渡した場合に、例外が発生することを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('a を持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a/></root>', 'utf8')))
    const [a] = whenStepSync('a を選ぶ', () => document.selectNodes('//a'))
    thenStepSync('コメントだけの断片を追加すると例外になる', () => {
      expect(() => {
        a?.appendChildXml('<!-- only comment -->')
      }).toThrow()
    })
  })

  it('document に対する appendChildXml は、ドキュメントのルートの子として要素を追加する', async () => {
    await explains('`XmlDocument` の `appendChildXml` のテストです。`p:sld` のルートに `mc:AlternateContent` の断片を追加した場合に、出力に `mc:AlternateContent` が含まれることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('p:sld だけの XML が parse されている', () => engine.parse(Buffer.from(`<p:sld xmlns:p="${NS_PRESENTATIONML}"></p:sld>`, 'utf8')))
    const fragment = `<mc:AlternateContent xmlns:mc="${NS_MARKUP_COMPATIBILITY}"/>`
    givenStepSync('document のルートに mc:AlternateContent が追加されている', () => {
      document.appendChildXml(fragment)
    })
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('mc:AlternateContent が出力にある', () => {
      expect(out).toContain('mc:AlternateContent')
    })
  })

  it('addNextSiblingXml は、自身の直後に挿入し、最後の子の場合は末尾に追加する', async () => {
    await explains('`addNextSiblingXml` のテストです。`<root><a/><b/></root>` の `a` と `b` の後ろに `a2` と `b2` を追加した場合に、出力が `<root><a/><a2/><b/><b2/></root>` になることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('a と b を持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a/><b/></root>', 'utf8')))
    givenStepSync('a の後ろに a2、最後の子 b の後ろに b2 が追加されている', () => {
      const [a] = document.selectNodes('//a')
      a?.addNextSiblingXml('<a2/>')
      const [b] = document.selectNodes('//b')
      b?.addNextSiblingXml('<b2/>')
    })
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('兄弟が指定した順に並ぶ', () => {
      expect(out).toContain('<root><a/><a2/><b/><b2/></root>')
    })
  })

  it('getAttr に prefix のない名前を指定しても、prefix 付きの属性には一致しない', async () => {
    await explains('`getAttr` のテストです。`r:id` を持つ要素に `id` を指定した場合は `undefined` が返り、`r:id` と `plain` を指定した場合は値が返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const xml = `<root xmlns:r="${NS_OFFICE_RELATIONSHIPS}"><foo r:id="rId1" plain="p"/></root>`
    const document = givenStepSync('prefix 付きと無しの属性を持つ XML が parse されている', () => engine.parse(Buffer.from(xml, 'utf8')))
    const attributes = whenStepSync('id・r:id・plain を取得する', () => {
      const [foo] = document.selectNodes('//foo')
      return { bare: foo?.getAttr('id'), prefixed: foo?.getAttr('r:id'), plain: foo?.getAttr('plain') }
    })
    thenStepSync('prefix なしの id が一致せず、ほかは値が返る', () => {
      expect(attributes.bare).toBeUndefined()
      expect(attributes.prefixed).toBe('rId1')
      expect(attributes.plain).toBe('p')
    })
  })

  it('テキスト中の CR は、文字参照 &#13; として出力し、再び parse しても保つ', async () => {
    await explains('CR を含むテキストの出力のテストです。`&#13;` を含むテキストと `setText` で設定した CR が、`&#13;` として出力され、再度 `parse` した後も CR として取得できることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('CR の文字参照を含む XML が parse されている', () => engine.parse(Buffer.from('<root><t>x&#13;y</t><u>z</u></root>', 'utf8')))
    givenStepSync('u のテキストが CR 入りに書き換えられている', () => {
      document.selectNodes('//u')[0]?.setText('a\rb')
    })
    const out = givenStepSync('XML が serialize されている', () => engine.serialize(document).toString('utf8'))
    const again = whenStepSync('出力を parse し直す', () => engine.parse(engine.serialize(document)))
    thenStepSync('CR が文字参照で出力され、parse し直すと CR に戻る', () => {
      expect(out).toContain('<t>x&#13;y</t>')
      expect(out).toContain('<u>a&#13;b</u>')
      expect(again.selectNodes('//t')[0]?.text()).toBe('x\ry')
    })
  })

  it('serialize は、XML 宣言とルートの間の空白を取り除き、ルートの後に改行を 1 つ置く', async () => {
    await explains('`serialize` の整形のテストです。宣言の後に空白がある入力と、宣言のない入力のどちらの場合も、宣言の次の行に `<root/>` が続き、末尾が改行 1 つになることを確認します。')
    const engine = new XmldomXmlEngine()
    const inputs = givenStepSync('宣言の後に空白がある入力と宣言のない入力がある', () => ({
      withDeclaration: '<?xml version="1.0" encoding="UTF-8"?>\n\t\t<root/>',
      withoutDeclaration: '<root/>',
    }))
    const outputs = whenStepSync('2 つの入力を parse して serialize する', () => {
      const withDeclaration = engine.parse(Buffer.from(inputs.withDeclaration, 'utf8'))
      const withoutDeclaration = engine.parse(Buffer.from(inputs.withoutDeclaration, 'utf8'))
      return {
        withDeclaration: engine.serialize(withDeclaration).toString('utf8'),
        withoutDeclaration: engine.serialize(withoutDeclaration).toString('utf8'),
      }
    })
    thenStepSync('どちらも宣言の次の行に root が続き、末尾が改行 1 つになる', () => {
      expect(outputs.withDeclaration)
        .toBe('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<root/>\n')
      expect(outputs.withoutDeclaration)
        .toBe('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<root/>\n')
    })
  })

  it('宣言されていない名前空間の prefix を含む断片を渡すと、例外が発生する', async () => {
    await explains('名前空間の検証のテストです。未宣言の `p:` を含む断片 `<p:x/>` を、`appendChildXml`・`replaceWithXml`・`addNextSiblingXml` へ渡した場合に、いずれも例外が発生することを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('a と b を持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a/><b/></root>', 'utf8')))
    const [a, b] = whenStepSync('a と b を選ぶ', () => [document.selectNodes('//a')[0], document.selectNodes('//b')[0]])
    thenStepSync('未宣言の prefix を含む断片を 3 つの操作へ渡すと例外になる', () => {
      expect(() => {
        a?.appendChildXml('<p:x/>')
      }).toThrow()
      expect(() => {
        a?.replaceWithXml('<p:x/>')
      }).toThrow()
      expect(() => {
        b?.addNextSiblingXml('<p:x/>')
      }).toThrow()
    })
  })

  it('先頭に BOM（U+FEFF）がある入力も parse できる', async () => {
    await explains('BOM を含む入力の `parse` のテストです。先頭に `U+FEFF` がある XML を `parse` して `serialize` した場合に、出力に `<root/>` が含まれることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('先頭に BOM がある XML が parse されている', () => engine.parse(Buffer.from('\u{FEFF}<root/>', 'utf8')))
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('root が出力にある', () => {
      expect(out).toContain('<root/>')
    })
  })

  it('XML 宣言がなく xml-stylesheet の処理命令で始まる入力は、その処理命令を保持する', async () => {
    await explains('処理命令を含む入力のテストです。宣言がなく `xml-stylesheet` で始まる XML を `serialize` した場合に、XML 宣言が付き、`xml-stylesheet` の処理命令がそのまま保たれることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('xml-stylesheet で始まる XML が parse されている', () => engine.parse(
      Buffer.from('<?xml-stylesheet type="text/xsl" href="x.xsl"?><root/>', 'utf8'),
    ))
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('宣言が付き、処理命令が保たれる', () => {
      expect(out).toBe(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        + '<?xml-stylesheet type="text/xsl" href="x.xsl"?><root/>\n',
      )
    })
  })

  it('属性値の CR は文字参照のまま保ち、CDATA 中の CR は parse 時に LF へ正規化する', async () => {
    await explains('CR の扱いのテストです。属性値とテキストの `&#13;` は文字参照として出力され、CDATA の中の生の CR は `parse` の時点で LF になって出力されることを確認します。')
    const engine = new XmldomXmlEngine()
    // 属性値・テキストノードは文字参照 `&#13;` を使う（生の \r は改行正規化で LF になる）。CDATA は生の \r を置く（CDATA 内の `&#13;` は decode されずリテラルのまま残る）。
    const document = givenStepSync('属性値・CDATA・テキストに CR を含む XML が parse されている', () => engine.parse(
      Buffer.from('<root a="x&#13;y"><![CDATA[c\rd]]><t>e&#13;f</t></root>', 'utf8'),
    ))
    const out = whenStepSync('XML を serialize する', () => engine.serialize(document).toString('utf8'))
    thenStepSync('属性値と CDATA とテキストの CR が文字参照で出力される', () => {
      // 属性値: xmldom が serialize 時点で既に &#13; を出力する。
      expect(out).toContain('a="x&#13;y"')
      // CDATA: 生の CR は parse 時の改行正規化で LF に化ける（&#13; 化は起きない）。
      expect(out).toContain('<![CDATA[c\nd]]>')
      // テキストノード: &#13; は CR にデコードされ、serialize で文字参照に戻される。
      expect(out).toContain('<t>e&#13;f</t>')
    })
  })

  it('selectNodes にスカラを返す XPath（count など）を渡すと、空の配列を返す', async () => {
    await explains('`selectNodes` の戻り値のテストです。`count(//a)` のように数値を返す XPath を実行した場合に、空の配列が返ることを確認します。')
    const engine = new XmldomXmlEngine()
    const document = givenStepSync('a を 2 つ持つ XML が parse されている', () => engine.parse(Buffer.from('<root><a/><a/></root>', 'utf8')))
    const nodes = whenStepSync('数値を返す count(//a) を実行する', () => document.selectNodes('count(//a)'))
    thenStepSync('空の配列が返る', () => {
      expect(nodes).toEqual([])
    })
  })
})
