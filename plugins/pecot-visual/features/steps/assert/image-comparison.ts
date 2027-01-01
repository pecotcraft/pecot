// 画像を Chromium で描画し、画素を比べる
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'

const SIZE = { width: 480, height: 270 }

/**
SVG を、画像として Chromium で表示して撮影する
*/
export async function screenshotSvg(svg: string): Promise<Buffer> {
  const browser = await launchChromium()
  try {
    const page = await browser.newPage({ viewport: SIZE })
    await page.setContent(`<body style="margin: 0"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" style="display: block; width: 100vw; height: 100vh"></body>`)
    return await page.screenshot()
  }
  finally {
    await browser.close()
  }
}

/**
HTML を、PPTX の画像と同じ 2 倍の解像度で Chromium に表示して撮影する
*/
export async function screenshotHtml(html: string, viewport: Readonly<{ width: number, height: number }>): Promise<Buffer> {
  const browser = await launchChromium()
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2 })
    await page.setContent(`<body style="margin: 0">${html}</body>`)
    return await page.screenshot()
  }
  finally {
    await browser.close()
  }
}

/**
2 つの PNG を同じ大きさで白の背景に描画し、色の差が tolerance を超える画素の割合を返す
*/
export async function compareImages(first: Readonly<Buffer>, second: Readonly<Buffer>, tolerance = 96): Promise<number> {
  const browser = await launchChromium()
  try {
    const page = await browser.newPage()
    return await page.evaluate(async ({ urls, width, height, limit }) => {
      const [left, right] = await Promise.all(urls.map(async (url) => {
        const image = new globalThis.Image()
        image.src = url
        await image.decode()
        const canvas = globalThis.document.createElement('canvas')
        Object.assign(canvas, { width, height })
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('canvas を作成できませんでした')
        context.fillStyle = 'white'
        context.fillRect(0, 0, width, height)
        context.drawImage(image, 0, 0, width, height)
        return context.getImageData(0, 0, width, height).data
      }))
      let different = 0
      for (let offset = 0; offset < width * height * 4; offset += 4) {
        if ([0, 1, 2].some(channel => Math.abs((left?.[offset + channel] ?? 0) - (right?.[offset + channel] ?? 0)) > limit)) different += 1
      }
      return different / (width * height)
    }, { urls: [first, second].map(image => `data:image/png;base64,${image.toString('base64')}`), ...SIZE, limit: tolerance })
  }
  finally {
    await browser.close()
  }
}
