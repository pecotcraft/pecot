// markdown-render が pecot-render/<ID> に積んだ commit を取り、描いた HTML を github-markdown-css で包んだ下見のページにする。
// 引数はブランチ・result の sha・書き出す先。remote-tracking のブランチ・作業ツリー・index・HEAD は変えない。書いたパスを出す
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const fail = (message) => {
  console.error(`描画を取り出せません: ${message}`)
  process.exit(1)
}
// raw.githubusercontent.com は text/plain と nosniff で返し <link> では読めないので、取ってページに埋め込む
const CSS_URL = process.env.PECOT_RENDER_CSS_URL || 'https://raw.githubusercontent.com/sindresorhus/github-markdown-css/v5.9.0/github-markdown-light.css'
const CSS_SHA256 = 'de2d14b5290b8cf2af74c95e92560d9c00642ae72de0b856cece3e4eddb2d885'

const [branch, sha, destination] = process.argv.slice(2)
if (!/^pecot-render\/./u.test(branch ?? '')) fail(`ブランチが pecot-render/ で始まりません（${branch ?? ''}）`)
if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(sha ?? '')) fail(`sha が commit の完全な SHA ではありません（${sha ?? ''}）`)
if (!destination) fail('書き出す先がありません')

const git = (arguments_) => {
  try {
    return execFileSync('git', arguments_, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  }
  catch (error) {
    throw new Error(`git ${arguments_[0]} が失敗しました: ${(error.stderr || error.message).trim()}`, { cause: error })
  }
}

const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const page = (name, css, body) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)}</title>
<style>
${css}
.markdown-body {
  box-sizing: border-box;
  min-width: 200px;
  max-width: 980px;
  margin: 0 auto;
  padding: 45px;
}

@media (max-width: 767px) {
  .markdown-body {
    padding: 15px;
  }
}
</style>
</head>
<body>
<article class="markdown-body">${body}</article>
</body>
</html>
`

const readRendered = () => {
  git(['fetch', '--no-tags', '--refmap=', 'origin', `refs/heads/${branch}`])
  const fetched = git(['rev-parse', 'FETCH_HEAD']).trim()
  if (fetched !== sha) throw new Error(`${branch} の先頭が result の sha と違います（${fetched}・${sha}）`)
  const names = git(['ls-tree', '-z', sha]).split('\0').filter(Boolean)
    .map(line => [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)])
    .filter(([meta]) => meta.split(' ', 2)[1] === 'blob')
    .map(([, name]) => name)
  const markdowns = names.filter(name => name.endsWith('.md'))
  if (markdowns.length === 0) throw new Error(`${branch} の commit に .md がありません`)
  const missing = markdowns.map(name => `${name.slice(0, -'.md'.length)}.html`).filter(name => !names.includes(name))
  if (missing.length > 0) throw new Error(`描いた HTML がありません（${missing.join('・')}）`)
  return names.filter(name => name.endsWith('.html')).map(name => ({ name, body: git(['cat-file', 'blob', `${sha}:${name}`]) }))
}

const fetchCss = async () => {
  let response
  try {
    response = await fetch(CSS_URL)
  }
  catch (error) {
    throw new Error(`CSS を取れません（${CSS_URL}）: ${error.cause?.message ?? error.message}`, { cause: error })
  }
  if (!response.ok) throw new Error(`CSS を取れません（${CSS_URL}）: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== CSS_SHA256) throw new Error(`CSS の sha256 が違います（${digest}）`)
  return bytes.toString('utf8')
}

const main = async () => {
  try {
    const rendered = readRendered()
    const css = await fetchCss()
    fs.mkdirSync(destination, { recursive: true })
    for (const { name, body } of rendered) {
      const file = path.join(destination, name)
      fs.writeFileSync(file, page(name, css.trimEnd(), body))
      console.log(file)
    }
  }
  catch (error) {
    fail(error.message)
  }
}

main()
