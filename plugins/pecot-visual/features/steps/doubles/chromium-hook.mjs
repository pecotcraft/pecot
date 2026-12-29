// build した MCP サーバに読み込ませて、playwright をテストダブルに置き換える。
// eslint-disable-next-line n/no-unsupported-features/node-builtins -- engines の Node.js で動作する
import { registerHooks } from 'node:module'

const REPLACED = new Map([
  ['playwright', './playwright.mjs'],
  // 製品は、package.json と同じディレクトリにある cli.js を実行する
  ['playwright/package.json', './playwright/cli.js'],
])

registerHooks({
  resolve(specifier, context, nextResolve) {
    const replaced = REPLACED.get(specifier)
    return replaced === undefined ? nextResolve(specifier, context) : { url: new URL(replaced, import.meta.url).href, shortCircuit: true }
  },
})
