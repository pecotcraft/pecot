// Slidev のプロジェクトに本体が生成する `vite.config.ts` と `start.mjs` の中身。
//
// テンプレートからはコピーしない。中身は本体の版とテーマの名前だけで決まる。
// create が書き、dev・convert・sync が、今の内容と違えば書き直す。
// テーマの peerDependencies は、生成した設定が読み込み時に求める。テーマの版を上げても内容は変わらない。

export interface ViteConfigOptions {
  /**
  Slidev のプロジェクトの `node_modules` に張るテーマのパッケージ名。
  渡すと、そのテーマの `public/` を `/theme/` で配る設定を書く。
  省略すると書かない。
  */
  readonly themeName?: string
}

function quoted(value: string): string {
  return `'${value.replaceAll('\\', '\\\\').replaceAll('\'', '\\\'')}'`
}

/**
テーマの `public/` を `/theme/` へ配る設定と、テーマの warmup の行。
テーマの `peerDependencies` を求めて `themePeers` に置く行も含む（`resolve.dedupe` に渡す）。

Slidev 53 は、テーマの `public/` の絶対パスと `*` を vite-plugin-static-copy へ渡す。
そのままでは、出力先にテーマまでのパスが残り、`public/assets/` の下のファイルも拾われない。
そこで `slidev.staticCopy.targets` で上書きする。
パスは設定の読み込み時に Slidev のプロジェクトから求めるので、Slidev のプロジェクトを別の端末へ移しても動く。

`stripBase` は、Slidev のプロジェクトからテーマの `public/` までの区間の数。
vite-plugin-static-copy は、Slidev のプロジェクトからの相対パスの先頭の `../` だけを外して出力先に残す。
その残りを、この数だけ削る。
*/
function themePublicLines(themeName: string): string[] {
  return [
    '',
    '// location of the Slidev project, next to this config file.',
    'const projectDirectory = path.dirname(fileURLToPath(import.meta.url))',
    '',
    '// resolve the real path; return undefined when it is missing and leave it to the Slidev default.',
    'function resolveRealPath(...segments: string[]): string | undefined {',
    '  try {',
    '    return realpathSync(path.join(...segments))',
    '  }',
    '  catch {',
    '    return undefined',
    '  }',
    '}',
    '',
    '// make glob special characters match literally; normalize the Windows separator to /.',
    'function escapeGlob(value: string): string {',
    '  const posixPath = path.sep === \'\\\\\' ? value.replaceAll(\'\\\\\', \'/\') : value',
    '  const specials = path.sep === \'\\\\\' ? /[()[\\]{}!+@]/gu : /[\\\\()[\\]{}!*?|+@]/gu',
    '  return posixPath.replaceAll(specials, \'\\\\$&\')',
    '}',
    '',
    '// real path of the theme and its public/.',
    `const themeRoot = resolveRealPath(projectDirectory, 'node_modules', ${quoted(themeName)})`,
    'const themePublic = themeRoot === undefined ? undefined : resolveRealPath(themeRoot, \'public\')',
    '',
    '// names in the theme peerDependencies that resolve from node_modules of the Slidev project.',
    '// optional ones are excluded; Vite resolves dedupe names from the root only and fails to start when one is not found.',
    '// return an empty list when the file is unreadable or not JSON, so loading the config does not stop.',
    'function readThemePeers(): string[] {',
    '  if (themeRoot === undefined) return []',
    '  try {',
    '    const manifest = JSON.parse(readFileSync(path.join(themeRoot, \'package.json\'), \'utf8\')) as {',
    '      peerDependencies?: Record<string, string>',
    '      peerDependenciesMeta?: Record<string, { optional?: boolean }>',
    '    }',
    '    const optional = manifest.peerDependenciesMeta ?? {}',
    '    return Object.keys(manifest.peerDependencies ?? {}).filter(name =>',
    '      optional[name]?.optional !== true && resolveRealPath(projectDirectory, \'node_modules\', name) !== undefined)',
    '  }',
    '  catch {',
    '    return []',
    '  }',
    '}',
    '',
    'const themePeers = readThemePeers()',
    '',
    '// number of segments from the Slidev project to the theme public/ (leading ../ are not counted).',
    'const themePublicDepth = themePublic === undefined',
    '  ? 0',
    '  : path.relative(projectDirectory, themePublic).split(/[\\\\/]/u).filter(segment => segment !== \'..\').length',
    '',
    'const themeStaticCopy = themePublic === undefined',
    '  ? {}',
    '  : {',
    '      staticCopy: {',
    '        targets: [',
    '          {',
    '            src: `${escapeGlob(themePublic)}/**/*`,',
    '            dest: \'theme\',',
    '            rename: { stripBase: themePublicDepth },',
    '          },',
    '        ],',
    '      },',
    '    }',
    '',
    '// transform theme layouts, components and styles in the warmup at dev start.',
    '// Vite ignores globs under node_modules, so write them with the real path of the theme.',
    '// files of the same name on the Slidev project side override the theme and belong to the user, so list them with relative globs.',
    'const themeServer = themeRoot === undefined',
    '  ? {}',
    '  : {',
    '      warmup: {',
    '        clientFiles: [',
    '          `${escapeGlob(themeRoot)}/layouts/**/*.vue`,',
    '          `${escapeGlob(themeRoot)}/components/**/*.vue`,',
    '          `${escapeGlob(themeRoot)}/styles/**/*.css`,',
    '          \'./layouts/**/*.vue\',',
    '          \'./components/**/*.vue\',',
    '          \'./styles/**/*.css\',',
    '        ],',
    '      },',
    '    }',
  ]
}

/**
`localhost` 以外から開いたプレビューと、ほかのサイトのページからの、ファイルの変更を拒否する Vite のプラグイン。
*/
const READ_ONLY_PLUGIN_LINES: readonly string[] = [
  '// only a preview opened at localhost can change files; every other connection can view the slides and turn pages.',
  '// anything not allowed here is rejected, so write routes that Slidev adds later are rejected too.',
  'function isSameOrigin({ headers }: IncomingMessage): boolean {',
  '  return headers.origin === undefined || URL.parse(headers.origin)?.host === headers.host',
  '}',
  '',
  'function canEdit(request: IncomingMessage): boolean {',
  '  return /^(?:::1$|(?:::ffff:)?127\\.)/u.test(request.socket.remoteAddress ?? \'\') && isSameOrigin(request)',
  '}',
  '',
  'function isAllowed(request: IncomingMessage): boolean {',
  '  if (canEdit(request)) return true',
  '  const [route = \'\'] = (request.url ?? \'\').split(\'?\', 1)',
  '  if (request.method === \'POST\') return route === \'/@server-reactive/nav\' && isSameOrigin(request)',
  '  // routes match without regard to case.',
  '  return (request.method === \'GET\' || request.method === \'HEAD\') && !/\\/__(?:mcp|open-in-editor)/iu.test(route)',
  '}',
  '',
  'function isViteEvent(message: unknown): boolean {',
  '  try {',
  '    return JSON.parse(String(message)).event.startsWith(\'vite:\')',
  '  }',
  '  catch {',
  '    return false',
  '  }',
  '}',
  '',
  'const readOnlyOutsideLocalhost: Plugin = {',
  '  name: \'pecotv:read-only-outside-localhost\',',
  '  apply: \'serve\',',
  '  configureServer: {',
  '    order: \'pre\',',
  '    handler(server) {',
  '      server.middlewares.use((request, response, next) => {',
  '        if (isAllowed(request)) {',
  '          next()',
  '          return',
  '        }',
  '        response.statusCode = 403',
  '        response.setHeader(\'Content-Type\', \'text/plain\')',
  '        response.end(\'Files can be changed only from a preview opened at localhost.\')',
  '      })',
  '      server.ws.on(\'connection\', (socket, request) => {',
  '        if (canEdit(request)) return',
  '        const emit = socket.emit.bind(socket)',
  '        socket.emit = (event: string | symbol, ...values: unknown[]) =>',
  '          event === \'message\' && !isViteEvent(values[0]) ? false : emit(event, ...values)',
  '      })',
  '    },',
  '  },',
  '}',
]

/**
`vite.config.ts` の中身。
中身は 1 行 1 要素の配列で組み立てる。
*/
export function viteConfigSource(options: Readonly<ViteConfigOptions>): string {
  const themeName = options.themeName
  const dedupeLine = themeName === undefined ? '    dedupe: [],' : '    dedupe: themePeers,'
  const themeLines = themeName === undefined ? [] : themePublicLines(themeName)
  const importLines = themeName === undefined
    ? []
    : [
        'import { readFileSync, realpathSync } from \'node:fs\'',
        'import path from \'node:path\'',
        'import { fileURLToPath } from \'node:url\'',
      ]
  const slidevLines = themeName === undefined
    ? []
    : [
        '  // serve the theme public/ at /theme/.',
        '  slidev: themeStaticCopy,',
      ]
  const serverSpread = themeName === undefined ? [] : ['    ...themeServer,']
  return [
    '// generated by pecotv; rewritten when pecotv is updated.',
    '// put extra Vite settings in setup/vite-plugins.ts.',
    '/// <reference types="@slidev/types" />',
    'import type { IncomingMessage } from \'node:http\'',
    ...importLines,
    'import { defineConfig, type Plugin } from \'vite\'',
    ...themeLines,
    '',
    ...READ_ONLY_PLUGIN_LINES,
    '',
    'export default defineConfig({',
    '  // keep the cache inside the Slidev project.',
    '  // sharing node_modules/.vite causes conflicts.',
    '  cacheDir: \'./.vite\',',
    '  plugins: [readOnlyOutsideLocalhost],',
    '  resolve: {',
    '    // node_modules and the theme are linked with symlinks.',
    '    // with the Vite default (false), scoped CSS of Vue files behind a symlink is left out of the build.',
    '    preserveSymlinks: true,',
    '    // dedupe the theme peerDependencies to the single copy of the main package.',
    dedupeLine,
    '  },',
    ...slidevLines,
    '  server: {',
    ...serverSpread,
    '    // keep the browser from using stale transform results after the dev server restarts.',
    '    // with stale results, CSS outside the allow list is rejected with 403 and the preview stays blank.',
    '    headers: { \'Cache-Control\': \'no-cache\' },',
    '  },',
    '  define: {',
    '    // slide_convert loads the print page once and converts all pages.',
    '    // this setting puts the print route into the built SPA.',
    '    // it is a Slidev-internal define, not a public API.',
    '    // when this flag has no effect on a build, pecotv warns and converts the old way.',
    '    __SLIDEV_FEATURE_PRINT__: \'true\',',
    '  },',
    '})',
  ].join('\n')
  + '\n'
}

/**
`start.mjs` の中身。
MCP を使わない環境で、手動でプレビューを起動するためのスクリプト。
*/
export const START_SCRIPT_SOURCE: string = [
  '#!/usr/bin/env node',
  '',
  '/**',
  ' * OS-independent Slidev start script (generated by pecotv).',
  ' *',
  ' * A way to preview manually in environments that do not use MCP.',
  ' * It targets editors and plain terminals that have not registered the pecot-visual server.',
  ' * The directory of this script is the working root.',
  ' * node_modules is prepared by the slide_create and slide_sync tools.',
  ' * When it is missing, the script points to sync and exits.',
  ' * It starts the Slidev bin directly with node.',
  ' */',
  '',
  'import { fileURLToPath } from \'node:url\'',
  'import { dirname, join } from \'node:path\'',
  'import { spawn } from \'node:child_process\'',
  'import { existsSync } from \'node:fs\'',
  '',
  'const __filename = fileURLToPath(import.meta.url)',
  'const __dirname = dirname(__filename)',
  '',
  'const slidevBin = join(__dirname, \'node_modules\', \'@slidev\', \'cli\', \'bin\', \'slidev.mjs\')',
  '',
  'if (!existsSync(slidevBin)) {',
  '  console.error(\'error: @slidev/cli not found at \' + slidevBin + \'.\')',
  '  console.error(\'  call the slide_sync tool with dir: \' + __dirname)',
  '  process.exit(1)',
  '}',
  '',
  'const slidevArgs = [slidevBin, \'--remote\']',
  'const port = process.env.SLIDEV_PORT',
  'if (port) {',
  '  slidevArgs.push(\'--port\', port)',
  '}',
  '',
  'const slidev = spawn(process.execPath, slidevArgs, {',
  '  cwd: __dirname,',
  '  stdio: \'inherit\',',
  '})',
  '',
  'slidev.on(\'error\', (error) => {',
  '  console.error(\'error: Failed to start Slidev:\', error)',
  '  process.exit(1)',
  '})',
  '',
  'slidev.on(\'exit\', (code) => {',
  '  process.exit(code ?? 0)',
  '})',
].join('\n')
+ '\n'
