/* eslint-disable security/detect-non-literal-fs-filename -- Slidev のプロジェクトの画像だけを読む */
// dom-to-pptx のテストダブル。スライドの DOM の文字・画像・アニメーションを含む、1 枚の PPTX を返す
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'

import { ZipFile } from 'yazl'

/* eslint-disable unicorn/prefer-https -- OOXML の名前空間は、ECMA-376 が http で定める識別子 */
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const NAMESPACES = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${OFFICE}"`
/* eslint-enable unicorn/prefer-https */
const CONTENT = 'application/vnd.openxmlformats-officedocument.presentationml'
// PowerPoint の開始のアニメーションの番号
const PRESETS = new Map([['fade-in', 10], ['zoom-in', 23], ['fly-in', 2]])
const FIRST_SHAPE = 2
const FIRST_IMAGE = 100

function escapeXml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function relationships(entries) {
  const items = entries.map(([id, type, target]) => `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`)
  return `<Relationships xmlns="${PACKAGE}/relationships">${items.join('')}</Relationships>`
}

// 実物と同じように、data-pptx-animation の指定が無ければ、CSS アニメーションの名前から番号を決める
function presetOf(element) {
  const css = /animation(?:-name)?:\s*([\w-]+)/u.exec(element.getAttribute('style') ?? '')?.[1]
  return PRESETS.get(element.dataset.pptxAnimation ?? css)
}

function shape({ text }, index) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${FIRST_SHAPE + index}" name="Text ${index + 1}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${escapeXml(text)}</a:t></a:r></a:p></p:txBody></p:sp>`
}

function picture(index) {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${FIRST_IMAGE + index}" name="Image ${index + 1}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImage${index + 1}"/></p:blipFill><p:spPr/></p:pic>`
}

function timing(shapes) {
  const effects = shapes.map(({ preset }, index) => preset === undefined
    ? ''
    : `<p:par><p:cTn id="${10 + index * 2}" presetID="${preset}" presetClass="entr" nodeType="clickEffect"><p:childTnLst><p:set><p:cBhvr><p:cTn id="${11 + index * 2}"/><p:tgtEl><p:spTgt spid="${FIRST_SHAPE + index}"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par>`)
  const content = effects.join('')
  return content === '' ? '' : `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" nodeType="tmRoot"><p:childTnLst>${content}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`
}

// notesSlide の part が無いと、製品はノートを設定できない
function partsOf(shapes, images) {
  return [
    ['ppt/presentation.xml', `<p:presentation ${NAMESPACES}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', relationships([['rId1', 'slide', 'slides/slide1.xml']])],
    ['[Content_Types].xml', `<Types xmlns="${PACKAGE}/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/ppt/presentation.xml" ContentType="${CONTENT}.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="${CONTENT}.slide+xml"/><Override PartName="/ppt/notesSlides/notesSlide1.xml" ContentType="${CONTENT}.notesSlide+xml"/></Types>`],
    ['ppt/slides/slide1.xml', `<p:sld ${NAMESPACES}><p:cSld><p:spTree>${shapes.map((item, index) => shape(item, index)).join('')}${images.map((_image, index) => picture(index)).join('')}</p:spTree></p:cSld>${timing(shapes)}</p:sld>`],
    ['ppt/slides/_rels/slide1.xml.rels', relationships([['rIdNotes', 'notesSlide', '../notesSlides/notesSlide1.xml'], ...images.map((_image, index) => [`rIdImage${index + 1}`, 'image', `../media/image${index + 1}.png`])])],
    ['ppt/notesSlides/notesSlide1.xml', `<p:notes ${NAMESPACES}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`],
    ['ppt/notesSlides/_rels/notesSlide1.xml.rels', relationships([['rId1', 'slide', '../slides/slide1.xml']])],
    ...images.map((image, index) => [`ppt/media/image${index + 1}.png`, image]),
  ]
}

// 実物は、foreignObject のある SVG を http の URL から描画すると、変換を完了しない
async function readImage(project, source) {
  if (source.startsWith('data:')) return Buffer.from(source.slice(source.indexOf(',') + 1), 'base64')
  const file = path.join(project, 'public', new URL(source, 'http://localhost').pathname)
  if (!existsSync(file)) return
  const content = readFileSync(file)
  if (file.endsWith('.svg') && content.includes('<foreignObject')) await Promise.withResolvers().promise
  return content
}

// 実物は、グラデーションと画像の両方がある背景を 1 つのグラデーションとして扱い、失敗する。
// ::before と ::after の背景の画像は、PPTX に含めない
function backgroundSources(slide) {
  const { getComputedStyle } = slide.ownerDocument.defaultView
  return [slide, ...slide.querySelectorAll('*')].flatMap((element) => {
    const [background, ...decorations] = [undefined, '::before', '::after'].map(pseudo => getComputedStyle(element, pseudo).backgroundImage)
    const url = /url\("([^"]*)"\)/u.exec(background)?.[1]
    if ([background, ...decorations].some(layers => layers.includes('linear-gradient') && layers.includes('url("'))) throw new Error('ERROR! Unable to load image (image.onerror)')
    return url === undefined ? [] : [url]
  })
}

/**
ページの window.domToPptx に設定するもの。project は、画像を読む Slidev のプロジェクトのパス
*/
export function domToPptx(project) {
  return {
    async exportToPptx(slide) {
      const shapes = [...slide.querySelectorAll('h1, p, div, a')]
        .filter(element => element.children.length === 0 && element.textContent.trim() !== '')
        .map(element => ({ text: element.textContent.trim(), preset: presetOf(element) }))
      const sources = [...[...slide.querySelectorAll('img')].map(image => image.getAttribute('src')), ...backgroundSources(slide)]
      const contents = await Promise.all(sources.map(source => readImage(project, source)))
      const images = contents.filter(content => content !== undefined)
      const zip = new ZipFile()
      for (const [name, content] of partsOf(shapes, images)) zip.addBuffer(Buffer.from(content), name)
      zip.end()
      const pptx = await buffer(zip.outputStream)
      return { arrayBuffer: async () => pptx }
    },
  }
}
