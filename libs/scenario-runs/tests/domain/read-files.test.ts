/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは tests/fixtures の stream-json だけ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { pluginCopies, readFiles, requiredProjects } from '../../src/domain/read-files.js'
import { byCodePoint } from '../../src/domain/record.js'
import type { ProjectReference, ReadFilesInput } from '../../src/domain/read-files.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const FEATURES = 'plugins/pecot-workflow/cli/tests/features'
const FEATURE = `${FEATURES}/w-help.feature`
const STEPS = `${FEATURES}/steps/w-help.ts`
const SHARED: readonly string[] = [
  'libs/scenario-runs/src/cucumber/assert/world.ts',
  'libs/scenario-runs/src/cucumber/eval/context.ts',
  'libs/scenario-runs/src/domain/server-tools.ts',
  'libs/scenario-runs/src/infra/copy-plugin.ts',
  'libs/scenario-runs/src/infra/released-definition.ts',
  'libs/scenario-runs/src/infra/thread-bridge.ts',
]
const ROOT = 'plugins/pecot-workflow'
const STARTUP = [
  `${ROOT}/.claude-plugin/plugin.json`,
  `${ROOT}/.mcp.json`,
  `${ROOT}/agents/w-implementer.md`,
  `${ROOT}/hooks/hooks.json`,
  `${ROOT}/skills/w-help/SKILL.md`,
  `${ROOT}/skills/w-pr/SKILL.md`,
]
const W_HELP = [
  `${ROOT}/skills/w-help/SKILL.md`,
  `${ROOT}/skills/w-help/references/board-status.md`,
  `${ROOT}/skills/w-help/references/skills.md`,
]
const TEMPLATE = `${ROOT}/cli/templates/issue.md`
const REPO_FILES: readonly string[] = [
  FEATURE,
  STEPS,
  ...SHARED,
  'libs/scenario-runs/src/domain/select.ts',
  ...STARTUP,
  ...W_HELP,
  `${ROOT}/skills/w-pr/references/review.md`,
  `${ROOT}/cli/src/main.ts`,
  TEMPLATE,
  'plugins/pecot-visual/.claude-plugin/plugin.json',
  'plugins/pecot-visual/skills/v-drawio/SKILL.md',
  'libs/workflow-core/src/index.ts',
  'README.md',
]
const PECOT_WORKFLOW: ProjectReference = { project: 'pecot-workflow', root: ROOT }
const BUILD_INPUTS: readonly string[] = [`${ROOT}/cli/src/main.ts`, 'libs/workflow-core/src/index.ts', 'nx.json']
const COPY = '/root/.cache/pecot/scenario-runs/capture-mxehdaw4/plugin-pecot-workflow'

function fixture(name: string): unknown[] {
  const text = readFileSync(path.join(import.meta.dirname, '..', 'fixtures', `${name}.jsonl`), 'utf8')
  return text.split('\n').filter(line => line.trim() !== '').map((line): unknown => JSON.parse(line))
}

function sorted(files: readonly string[]): string[] {
  return files.toSorted(byCodePoint)
}

function base(overrides: Partial<ReadFilesInput>): ReadFilesInput {
  return { kind: 'assert', feature: FEATURE, featuresDirectory: FEATURES, repoFiles: REPO_FILES, ...overrides }
}

function init(plugins: readonly unknown[]): unknown {
  return { type: 'system', subtype: 'init', plugins }
}

function call(name: string, input: unknown, id = 'toolu_1'): unknown {
  return { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } }
}

function failure(id: string): unknown {
  return { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true }] } }
}

function denial(id: string, tool: string): unknown {
  return { type: 'system', subtype: 'permission_denied', tool_name: tool, tool_use_id: id }
}

const RESULT: unknown = { type: 'result' }
const PECOT_W = { name: 'pecot-w', path: COPY }

describe('readFiles', () => {
  it('子を起動しないシナリオは、.feature とステップ定義だけを読み込まれたファイルにする', async () => {
    await explains('読み込まれたファイルの求め方のテストです。依頼の文とコマンドのどちらも存在しない場合に、シナリオの `.feature`・共通のステップ定義と、写しの処理・`features/steps/` の下だけを返すことを確認します。')
    const input = givenStepSync('stream-json とコマンドの無い assert の Scenario がある', () => base({}))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('シナリオとステップ定義だけをパスの順に返す', () => {
      expect(read).toEqual({ known: true, files: sorted([...SHARED, STEPS, FEATURE]) })
    })
  })

  it('Skill と Read を呼んだ子のセッションは、起動のときのファイル・スキルの下・読んだファイルを返す', async () => {
    await explains('読み込まれたファイルの求め方のテストです。w-help を呼び、写しの references を読んだ stream-json の場合に、起動時のファイル・w-help の下のすべてのファイル・読んだファイルを返すことを確認します。')
    const input = givenStepSync('w-help を呼んで references を読んだ stream-json がある', () => base({ stream: fixture('skill-and-read') }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('ほかのスキルの references とほかのプラグインを含めずに返す', () => {
      expect(read).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...STARTUP, ...W_HELP.slice(1)]) })
    })
  })

  it('スキルを呼ばなかった子のセッションは、起動のときのファイルだけを返す', async () => {
    await explains('読み込まれたファイルの求め方のテストです。tool を呼ばずに答えた stream-json の場合に、シナリオのファイルと起動のときに読み込まれるファイルだけを返すことを確認します。')
    const input = givenStepSync('tool を呼ばずに答えた stream-json がある', () => base({ stream: fixture('no-skill') }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('シナリオのファイルと起動のときのファイルを返す', () => {
      expect(read).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...STARTUP]) })
    })
  })

  it('pecot のサーバの MCP のツールを呼んだ子のセッションは、build の入力と cli/templates の下を返す', async () => {
    await explains('読み込まれたファイルの求め方のテストです。pecot-workflow のサーバのツールを呼んだ場合に、失敗の結果でも、build の入力と `cli/templates/` の下を返すことを確認します。build の入力は `libs/workflow-core` を含みます。')
    const input = givenStepSync('workflow_doctor を呼んだ stream-json と、pecot-workflow の build の入力がある', () => base({
      stream: fixture('mcp-tool'),
      targetInputs: new Map([['pecot-workflow', BUILD_INPUTS]]),
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => ({ projects: requiredProjects(input), files: readFiles(input) }))
    thenStepSync('build の入力と cli/templates の下を含めて返す', () => {
      expect(read.projects).toEqual([PECOT_WORKFLOW])
      expect(read.files).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...STARTUP, ...BUILD_INPUTS, TEMPLATE]) })
    })
  })

  it('利用者が打ったコマンドは、bin を宣言した project の build の入力を返す', async () => {
    await explains('読み込まれたファイルの求め方のテストです。bin のコマンドを打った場合に、bin を宣言した project の build の入力と `cli/templates/` の下を返すことを確認します。同じ project は 1 回だけ数えます。')
    const input = givenStepSync('pecot-workflow-mcp を 2 回打ったコマンドの行がある', () => base({
      commands: ['pnpm exec pecot-workflow-mcp --help', 'npx --yes pecot-workflow-mcp doctor'],
      commandProjects: new Map([['pecot-workflow-mcp', PECOT_WORKFLOW]]),
      targetInputs: new Map([['pecot-workflow', BUILD_INPUTS]]),
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => ({ projects: requiredProjects(input), files: readFiles(input) }))
    thenStepSync('pecot-workflow の build の入力を返す', () => {
      expect(read.projects).toEqual([PECOT_WORKFLOW])
      expect(read.files).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...BUILD_INPUTS, TEMPLATE]) })
    })
  })

  it('失敗した Read、写しの外の Read、外の MCP のサーバ、写しに触れない Bash は数えない', async () => {
    await explains('読み込まれたファイルの求め方のテストです。失敗した `Read`・写しの外の `Read`・ほかのサーバのツール・写しに触れない `Bash` の場合に、ファイルを加えず、`known` を `true` のまま返すことを確認します。')
    const input = givenStepSync('数えない tool の呼び出しを持つ stream-json がある', () => base({
      stream: [
        init([PECOT_W, { name: 'builtin', path: 'builtin' }, { name: 'other', path: '/x/plugin-missing' }]),
        call('Read', { file_path: `${COPY}/skills/w-pr/references/review.md` }, 'toolu_failed'),
        failure('toolu_failed'),
        call('Read', { file_path: '/home/user/README.md' }),
        call('mcp__plugin_pecot-w_pecot-workflow-playwright__browser_click', {}),
        call('mcp__plugin_pecot-c_pecot-coordinator__x', {}),
        call('mcp__plugin_broken', {}),
        call('Bash', { command: 'ls /home/user' }),
        call('Skill', { skill: 'pecot-v:v-drawio' }),
        RESULT,
      ],
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('シナリオのファイルと起動のときのファイルだけを返す', () => {
      expect(read).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...STARTUP]) })
    })
  })

  it('接頭辞の無いスキルの名前は、1 つの写しだけが持つときにそのスキルの下を返す', async () => {
    await explains('読み込まれたファイルの求め方のテストです。プラグインの名前の接頭辞の無いスキルを呼んだ場合に、そのスキルを持つ写しが 1 つだけならスキルの下のファイルを返すことを確認します。')
    const input = givenStepSync('/w-help を呼んだ stream-json がある', () => base({ stream: [init([PECOT_W]), call('Skill', { skill: '/w-help' }), RESULT] }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('w-help の下のファイルを含めて返す', () => {
      expect(read.files).toEqual(expect.arrayContaining(W_HELP))
    })
  })

  it('リポの plugins の下から読み込んだプラグインも、読み込まれたファイルに数える', async () => {
    await explains('読み込まれたファイルの求め方のテストです。クラウドのスレッドは、clone したリポの `plugins/<ディレクトリ名>` からプラグインを読み込みます。init の plugins の path がリポの `plugins/` の下を指す場合に、そのプラグインの起動のときに読むファイルを返すことを確認します。')
    const input = givenStepSync('init の plugins に、path が /home/user/pecot/plugins/pecot-workflow のプラグインがある', () => base({
      stream: [init([{ name: 'pecot-w', path: `/home/user/pecot/${ROOT}`, source: 'pecot-w@inline' }]), RESULT],
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('plugins/pecot-workflow の起動時に読むファイルが含まれる', () => {
      expect(read).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...STARTUP]) })
    })
  })

  it.each([
    { case: 'stream-json に init が無い', input: { stream: [RESULT] } },
    { case: 'stream-json に result が無い', input: { stream: [init([PECOT_W])] } },
    { case: '写しの中を Grep で読んだ', input: { stream: [init([PECOT_W]), call('Grep', { pattern: 'x', path: COPY }), RESULT] } },
    { case: '写しの中の作業ツリーに無いファイルを Read した', input: { stream: [init([PECOT_W]), call('Read', { file_path: `${COPY}/skills/w-help/gone.md` }), RESULT] } },
    { case: 'init の plugins に作業ツリーのプラグインの写しが無い', input: { stream: [init([{ name: 'builtin', path: 'builtin' }]), RESULT] } },
    { case: 'pecot のサーバの project が分からない', input: { stream: [init([{ name: 'pecot-x', path: '/x/plugin-pecot-x' }]), call('mcp__plugin_pecot-x_pecot-x__run', {}), RESULT] } },
    { case: 'bin の無いコマンドを打った', input: { commands: ['pnpm exec unknown-tool'], commandProjects: new Map<string, ProjectReference>() } },
    { case: 'コマンドの行が空', input: { commands: ['pnpm exec'] } },
    { case: 'build の入力を決められない', input: { commands: ['pecot-workflow-mcp'], commandProjects: new Map([['pecot-workflow-mcp', PECOT_WORKFLOW]]) } },
  ])('読み込まれたファイルを決められないとき（$case）は known を false にする', async ({ input }) => {
    await explains('読み込まれたファイルの求め方のテストです。data-model が `read_files.known` を `false` にすると定める場合に、`known` を `false` にしてファイルを空で返すことを確認します。')
    const given = givenStepSync('読み込まれたファイルを決められない実行がある', () => base({
      repoFiles: [...REPO_FILES, 'plugins/pecot-x/.claude-plugin/plugin.json'],
      ...input,
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(given))
    thenStepSync('known を false にしてファイルを空にする', () => {
      expect(read).toEqual({ known: false, files: [] })
    })
  })

  it('権限で拒否された Bash・Grep・Glob は、写しの中を指していても数えない', async () => {
    await explains('読み込まれたファイルの求め方のテストです。写しの中を指す `Bash`・`Grep`・`Glob` を `permission_denied` で拒否した場合に、実行されなかったものとして扱い、`known` を `true` のまま返すことを確認します。')
    const input = givenStepSync('写しの中を指す呼び出しをすべて拒否した stream-json がある', () => base({
      stream: [
        init([PECOT_W]),
        call('Bash', { command: `ls ${COPY}` }, 'toolu_bash'),
        denial('toolu_bash', 'Bash'),
        call('Grep', { pattern: 'x', path: COPY }, 'toolu_grep'),
        denial('toolu_grep', 'Grep'),
        call('Glob', { pattern: '**', path: COPY }, 'toolu_glob'),
        denial('toolu_glob', 'Glob'),
        RESULT,
      ],
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('シナリオのファイルと起動のときのファイルを返す', () => {
      expect(read).toEqual({ known: true, files: sorted([...SHARED, FEATURE, STEPS, ...STARTUP]) })
    })
  })

  it('拒否されていない写しの中の Grep があると、拒否された呼び出しがあっても known を false にする', async () => {
    await explains('読み込まれたファイルの求め方のテストです。拒否された呼び出しと、拒否されずに写しの中を読んだ `Grep` の両方がある場合に、拒否は別の呼び出しに及ばず、`known` を `false` にすることを確認します。')
    const input = givenStepSync('拒否された Bash と、実行された写しの中の Grep を持つ stream-json がある', () => base({
      stream: [
        init([PECOT_W]),
        call('Bash', { command: `ls ${COPY}` }, 'toolu_bash'),
        denial('toolu_bash', 'Bash'),
        call('Grep', { pattern: 'x', path: COPY }, 'toolu_grep'),
        RESULT,
      ],
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('known を false にしてファイルを空にする', () => {
      expect(read).toEqual({ known: false, files: [] })
    })
  })

  it('読み込まれたファイルを決められないときは、build の入力を問い合わせる project を空にする', async () => {
    await explains('build の入力を問い合わせる project の求め方のテストです。写しの中を `Bash` で読んだ場合に、問い合わせる project を空で返すことを確認します。')
    const input = givenStepSync('写しの中を Bash で読み、MCP のツールも呼んだ stream-json がある', () => base({
      stream: [init([PECOT_W]), call('mcp__plugin_pecot-w_pecot-workflow__board_show', {}), call('Bash', { command: `cat ${COPY}/README.md` }), RESULT],
    }))
    const projects = whenStepSync('問い合わせる project を求める', () => requiredProjects(input))
    thenStepSync('空を返す', () => {
      expect(projects).toEqual([])
    })
  })

  it('pecot のサーバの resource を読んだ子のセッションは、そのサーバの project だけを問い合わせる', async () => {
    await explains('build の入力を問い合わせる project の求め方のテストです。`ReadMcpResourceTool` で pecot のサーバとほかのサーバの resource を読んだ場合に、pecot のサーバの project だけを返すことを確認します。')
    const input = givenStepSync('pecot-workflow とほかのサーバの resource を読んだ stream-json がある', () => base({
      stream: [
        init([PECOT_W]),
        call('ReadMcpResourceTool', { server: 'plugin:pecot-w:pecot-workflow', uri: 'pecot-template://pr/create' }, 'toolu_1'),
        call('ReadMcpResourceTool', { server: 'plugin:pecot-w:context7', uri: 'context7://x' }, 'toolu_2'),
        call('ReadMcpResourceTool', {}, 'toolu_3'),
        RESULT,
      ],
    }))
    const projects = whenStepSync('問い合わせる project を求める', () => requiredProjects(input))
    thenStepSync('pecot-workflow だけを返す', () => {
      expect(projects).toEqual([PECOT_WORKFLOW])
    })
  })

  it.for([
    { name: 'pecot-workflow のサーバを指定する', server: 'plugin:pecot-w:pecot-workflow', expected: [PECOT_WORKFLOW] },
    { name: 'サーバを省く', server: undefined, expected: [PECOT_WORKFLOW] },
    { name: 'ほかのサーバを指定する', server: 'plugin:pecot-w:context7', expected: [] },
  ])('resource の一覧の呼び出しで $name と、一覧を返す pecot のサーバの project だけを問い合わせる', async (row) => {
    await explains('build の入力を問い合わせる project の求め方のテストです。`ListMcpResourcesTool` で resource の一覧だけを読んだ場合に、一覧を返した pecot のサーバの project を返すことを確認します。')
    const input = givenStepSync(`resource の一覧の呼び出しで ${row.name} stream-json がある`, () => base({
      stream: [
        init([PECOT_W, { name: 'pecot-v', path: '/root/.cache/pecot/scenario-runs/capture-mxehdaw4/plugin-pecot-visual' }]),
        call('ListMcpResourcesTool', row.server === undefined ? {} : { server: row.server }),
        RESULT,
      ],
    }))
    const projects = whenStepSync('問い合わせる project を求める', () => requiredProjects(input))
    thenStepSync('一覧を返した pecot のサーバの project を返す', () => {
      expect(projects).toEqual(row.expected)
    })
  })
})

describe('readFiles（@eval の Scenario）', () => {
  const EVAL_FEATURE = `${FEATURES}/w-ready.feature`
  const SUPPORT = [`${FEATURES}/support/mocks/github/issue_read.md`, `${FEATURES}/support/scaffold/common.sh`]
  const EVAL_STEPS = `${FEATURES}/steps/eval/example-app.ts`
  const CONFIG = `${FEATURES}/cucumber.mjs`
  const RUNNER = [
    'libs/scenario-runs/src/domain/eval-case.ts',
    'libs/scenario-runs/src/domain/eval-output.ts',
    'libs/scenario-runs/src/infra/plugin-eval.ts',
  ]
  const EVAL_REPO_FILES = [
    ...REPO_FILES,
    EVAL_FEATURE,
    ...SUPPORT,
    EVAL_STEPS,
    CONFIG,
    ...RUNNER,
    `${FEATURES}/w-pr.feature`,
    `${FEATURES}/runs/w-ready.json`,
  ]

  it('@eval の Scenario は、.feature・step 定義・support・eval の実行の処理を返し、ほかの .feature と runs を返さない', async () => {
    await explains('@eval の Scenario の読み込まれたファイルの求め方のテストです。tool を呼ばない trace の場合に、`.feature`・`features/` の step 定義・support・cucumber.mjs を返すことを確認します。共通の step 定義・eval の実行の処理・起動のときのファイルも返します。ほかの `.feature` と `runs/` は返しません。')
    const input = givenStepSync('tool を呼ばずに答えた trace と、@eval の Scenario のあるリポがある', (): ReadFilesInput => ({
      kind: 'eval',
      feature: EVAL_FEATURE,
      featuresDirectory: FEATURES,
      repoFiles: EVAL_REPO_FILES,
      stream: fixture('no-skill'),
    }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('.feature と step 定義と support と eval の実行の処理と起動のときのファイルを返す', () => {
      expect(read).toEqual({
        known: true,
        files: sorted([EVAL_FEATURE, ...SHARED, ...RUNNER, STEPS, EVAL_STEPS, ...SUPPORT, CONFIG, ...STARTUP]),
      })
    })
  })

  it('assert の Scenario は、eval の実行の処理を返さない', async () => {
    await explains('assert の Scenario の読み込まれたファイルの求め方のテストです。eval の実行の処理があるリポでも、assert の Scenario には返さないことを確認します。')
    const input = givenStepSync('eval の実行の処理のあるリポの、子を起動しない assert の Scenario がある', () => base({ repoFiles: EVAL_REPO_FILES }))
    const read = whenStepSync('読み込まれたファイルを求める', () => readFiles(input))
    thenStepSync('eval の実行の処理を含めずに返す', () => {
      expect(read).toEqual({ known: true, files: sorted([FEATURE, ...SHARED, STEPS, EVAL_STEPS, ...SUPPORT, CONFIG]) })
    })
  })
})

describe('pluginCopies', () => {
  it('作業ツリーのプラグインの写しだけを、リポのパスと組にして返す', async () => {
    await explains('プラグインの写しの読み取りのテストです。init の plugins のうち、`plugin-<ディレクトリ名>` の形で作業ツリーにプラグインがあるものだけを、リポのパスと組にして返すことを確認します。')
    const lines = givenStepSync('写し・同期したプラグイン・組み込みのプラグインを持つ init がある', () => fixture('skill-and-read'))
    const copies = whenStepSync('写しを求める', () => pluginCopies(lines, REPO_FILES))
    thenStepSync('作業ツリーの pecot-workflow の写しだけを返す', () => {
      expect(copies).toEqual([{ path: COPY, root: ROOT, name: 'pecot-w' }])
    })
  })

  it('init が無いか plugins が配列でないときは、空を返す', async () => {
    await explains('プラグインの写しの読み取りのテストです。init が無い場合と、init の `plugins` が配列でない場合に、空を返すことを確認します。')
    const streams = givenStepSync('init の無い stream と plugins の無い init がある', () => [[RESULT], [{ type: 'system', subtype: 'init' }]])
    const copies = whenStepSync('写しを求める', () => streams.map(lines => pluginCopies(lines, REPO_FILES)))
    thenStepSync('どちらも空を返す', () => {
      expect(copies).toEqual([[], []])
    })
  })
})
