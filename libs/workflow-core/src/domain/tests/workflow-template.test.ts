import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { APP_SETTINGS, areSettingsPresent, evaluateRequirements, findWorkflowTemplate, isSettingPresent, PREVIOUS_APP_SETTINGS, registeredSettingNames, isOutdated, npxWorkflowMcpLines, pecotActionReferences, pinPecotActions, readTemplateVersion, userLines, hasPecotActionStep, WORKFLOW_TEMPLATES } from '../workflow-template.js'
import type { SettingList, SettingNames } from '../workflow-template.js'

const BUNDLED = [
  '# pecot-workflow-template: review 2',
  'jobs:',
  '  # pecot-review:prepare:begin',
  '  # Add steps here.',
  '  # pecot-review:prepare:end',
  '',
].join('\n')

function review(): NonNullable<ReturnType<typeof findWorkflowTemplate>> {
  const template = findWorkflowTemplate('review')
  if (template === undefined) throw new Error('review is not in the list')
  return template
}

describe('ワークフローの一覧', () => {
  it('review の行が、名前・ワークフローのファイル・置き先を持ち、要る設定としてモデルの認証だけを持つ', async () => {
    await explains('ワークフローの一覧のテストです。一覧が `board-sync` から `github-ops` までの 4 つの順に並び、`review` の行がファイル名・配置先と、必要な設定としてモデルの認証だけを持つことを確認します。')
    const templates = givenStepSync('ワークフローの一覧がある', () => WORKFLOW_TEMPLATES)
    const templateNames = whenStepSync('一覧の名前を順に読む', () => templates.map(template => template.name))
    const template = whenStepSync('一覧から review の行を取り出す', () => review())
    thenStepSync('4 つの名前を順に返し、review の行がファイル名・配置先と、モデルの認証だけの必要な設定を持つ', () => {
      expect(templateNames).toEqual(['board-sync', 'review', 'handoff', 'github-ops'])
      expect(template.templateFile).toBe('pecot-review.yml')
      expect(template.destination).toBe('.github/workflows/pecot-review.yml')
      expect(template.requirements.map(requirement => requirement.missing)).toEqual([
        'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*',
      ])
    })
  })

  it('handoff の行は、pecot-handoff.yml と配置先を持ち、review と同じエージェント用の認証を必要とする', async () => {
    await explains('ワークフローの一覧のテストです。`handoff` の行が、pecot-handoff.yml と配置先を持ち、`review` と同じエージェント用の認証を必要とすることを確認します。')
    const name = givenStepSync('名前 handoff がある', () => 'handoff')
    const template = whenStepSync('名前でワークフローを探す', () => findWorkflowTemplate(name))
    thenStepSync('pecot-handoff.yml と配置先を持ち、review と同じ認証を必要とする行を返す', () => {
      expect(template?.templateFile).toBe('pecot-handoff.yml')
      expect(template?.destination).toBe('.github/workflows/pecot-handoff.yml')
      expect(template?.requirements).toBe(review().requirements)
    })
  })

  it('一覧に存在しない名前を渡すと、undefined を返す', async () => {
    await explains('ワークフローの一覧のテストです。一覧に存在しない名前を渡した場合に、`undefined` を返すことを確認します。')
    const name = givenStepSync('一覧に存在しない名前 deploy がある', () => 'deploy')
    const template = whenStepSync('名前でワークフローを探す', () => findWorkflowTemplate(name))
    thenStepSync('何も返さない', () => {
      expect(template).toBeUndefined()
    })
  })
})

describe('readTemplateVersion', () => {
  it('1 行目のマーカーから、名前と版を読み取る', async () => {
    await explains('ワークフローの版を読み取る関数のテストです。1 行目に `# pecot-workflow-template: review 2` のマーカーがある場合に、名前 `review` と版 `2` を返すことを確認します。')
    const text = givenStepSync('1 行目に review 2 のマーカーを持つワークフローがある', () => BUNDLED)
    const version = whenStepSync('ワークフローの版を読み取る', () => readTemplateVersion(text))
    thenStepSync('名前 review と版 2 を返す', () => {
      expect(version).toEqual({ name: 'review', version: 2 })
    })
  })

  it('1 行目にマーカーが存在しない場合は、undefined を返す', async () => {
    await explains('ワークフローの版を読み取る関数のテストです。1 行目にマーカーが存在しない場合に、`undefined` を返すことを確認します。')
    const text = givenStepSync('1 行目にマーカーを持たないファイルがある', () => 'name: review\n# pecot-workflow-template: review 2\n')
    const version = whenStepSync('ワークフローの版を読み取る', () => readTemplateVersion(text))
    thenStepSync('何も返さない', () => {
      expect(version).toBeUndefined()
    })
  })
})

describe('isOutdated', () => {
  it('版が同じ場合は、古くないと判定する', async () => {
    await explains('ワークフローが古いかを判定する関数のテストです。インストール済みのファイルと同梱のワークフローの版が同じ場合に、古くないと判定することを確認します。')
    const installed = givenStepSync('同梱のワークフローと版が同じ、インストール済みのファイルがある', () => BUNDLED)
    const isStale = whenStepSync('ワークフローが古いかを判定する', () => isOutdated(installed, BUNDLED))
    thenStepSync('古くないと判定する', () => {
      expect(isStale).toBe(false)
    })
  })

  it('版が小さい場合は、古いと判定する', async () => {
    await explains('ワークフローが古いかを判定する関数のテストです。インストール済みのファイルの版が同梱のワークフローより小さい場合に、古いと判定することを確認します。')
    const installed = givenStepSync('同梱のワークフローより版が小さい、インストール済みのファイルがある', () => BUNDLED.replace('review 2', 'review 1'))
    const isStale = whenStepSync('ワークフローが古いかを判定する', () => isOutdated(installed, BUNDLED))
    thenStepSync('古いと判定する', () => {
      expect(isStale).toBe(true)
    })
  })

  it('マーカーが存在しないファイルは、古いと判定する', async () => {
    await explains('ワークフローが古いかを判定する関数のテストです。マーカーが存在しないファイルを、古いと判定することを確認します。')
    const installed = givenStepSync('マーカーを持たないファイルがある', () => 'name: review\n')
    const isStale = whenStepSync('ワークフローが古いかを判定する', () => isOutdated(installed, BUNDLED))
    thenStepSync('古いと判定する', () => {
      expect(isStale).toBe(true)
    })
  })

  it('マーカーの名前が異なる場合は、古いと判定する', async () => {
    await explains('ワークフローが古いかを判定する関数のテストです。マーカーの名前が同梱のワークフローと異なる場合に、古いと判定することを確認します。')
    const installed = givenStepSync('マーカーの名前が同梱のワークフローと異なるファイルがある', () => BUNDLED.replace('review 2', 'deploy 9'))
    const isStale = whenStepSync('ワークフローが古いかを判定する', () => isOutdated(installed, BUNDLED))
    thenStepSync('古いと判定する', () => {
      expect(isStale).toBe(true)
    })
  })
})

describe('userLines', () => {
  it('囲みの中にある、同梱のワークフローに存在しない行を返す', async () => {
    await explains('利用者が追加した行を取り出す関数のテストです。囲みの中に、同梱のワークフローに存在しない行がある場合に、その行を返すことを確認します。')
    const installed = givenStepSync('囲みの中に、同梱のワークフローに存在しない行を足したワークフローがある', () => BUNDLED.replace('  # Add steps here.', '  # Add steps here.\n  - run: pnpm install'))
    const lines = whenStepSync('利用者が追加した行を取り出す', () => userLines(installed, BUNDLED))
    thenStepSync('足した行を返す', () => {
      expect(lines).toEqual(['  - run: pnpm install'])
    })
  })

  it('囲みの外の行と、同梱のワークフローと同じ行は返さない', async () => {
    await explains('利用者が追加した行を取り出す関数のテストです。囲みの外の行と、同梱のワークフローと同じ行を、返さないことを確認します。')
    const installed = givenStepSync('囲みの外に行を足したワークフローがある', () => `${BUNDLED}extra: true\n`)
    const lines = whenStepSync('利用者が追加した行を取り出す', () => userLines(installed, BUNDLED))
    thenStepSync('何も返さない', () => {
      expect(lines).toEqual([])
    })
  })
})

// undefined は読めなかった一覧（名前は無し）
function list(found: readonly string[] | undefined): SettingList {
  return { names: new Set(found), complete: found !== undefined }
}

function names(secrets: readonly string[] | undefined, variables: readonly string[] | undefined): SettingNames {
  return {
    secrets: list(secrets),
    variables: list(variables),
  }
}

describe('isSettingPresent', () => {
  it('一覧が読めなくても、absent にある名前は登録が無いと判定する', async () => {
    await explains('名前の登録の有無の判定のテストです。一覧が `complete` でない場合に、`absent` にある名前を登録なし、`names` にある名前を登録あり、どちらにも無い名前を未定と判定することを確認します。')
    const settings = givenStepSync('一覧が読めず、登録の有無が 2 つの名前だけ分かっている', (): SettingNames => ({
      secrets: { names: new Set(['PECOT_AGENT_APP_PRIVATE_KEY']), complete: false, absent: new Set(['PECOT_WORKFLOW_APP_PRIVATE_KEY']) },
      variables: { names: new Set(), complete: false },
    }))
    const results = whenStepSync('3 つの名前の登録の有無を判定する', () => ['PECOT_AGENT_APP_PRIVATE_KEY', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', 'OTHER'].map(name => isSettingPresent(settings, { kind: 'secret', name })))
    thenStepSync('登録あり・登録なし・未定の順になり、App の鍵の組は登録なしになる', () => {
      expect(results).toEqual([true, false, undefined])
      expect(areSettingsPresent(settings, APP_SETTINGS)).toBe(false)
    })
  })
})

describe('registeredSettingNames', () => {
  it('ワークフローの要件の名前と、前の名前の App の鍵を、重複なく返す', async () => {
    await explains('`pecot-github-ops.yml` が登録の有無を渡す名前の一覧のテストです。全ワークフローの要件の名前と、前の名前の App の鍵の 4 つを、重複なく含むことを確認します。')
    givenStepSync('ワークフローの一覧がある', () => WORKFLOW_TEMPLATES)
    const found = whenStepSync('登録の有無を渡す名前を読み出す', () => registeredSettingNames().map(setting => `${setting.kind} ${setting.name}`))
    thenStepSync('App の鍵・PAT の組・モデルの認証・前の名前の 4 つを含み、重複が無い', () => {
      expect(found).toEqual(expect.arrayContaining(['variable PECOT_WORKFLOW_APP_CLIENT_ID', 'secret PECOT_WORKFLOW_APP_PRIVATE_KEY', 'secret PECOT_BOARD_SYNC_TOKEN', 'secret CLAUDE_CODE_OAUTH_TOKEN']))
      expect(found).toEqual(expect.arrayContaining(PREVIOUS_APP_SETTINGS.map(setting => `${setting.previous.kind} ${setting.previous.name}`)))
      expect(new Set(found).size).toBe(found.length)
    })
  })
})

describe('evaluateRequirements', () => {
  const requirements = review().requirements
  const anthropicVariables = ['FEDERATION_RULE_ID', 'ORGANIZATION_ID', 'SERVICE_ACCOUNT_ID', 'WORKSPACE_ID'].map(suffix => `PECOT_AGENT_ANTHROPIC_${suffix}`)

  it('secret と変数が存在しない場合は、モデルの認証を不足と判定する', async () => {
    await explains('必要な設定の判定のテストです。secret と変数が存在しない場合に、モデルの認証を `missing` と判定することを確認します。')
    const settings = givenStepSync('secret と変数が存在しない', () => names([], []))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync('モデルの認証を missing と判定する', () => {
      expect(results).toEqual([{ name: 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*', state: 'missing' }])
    })
  })

  it('secret のトークンが存在する場合は、条件を満たすと判定する', async () => {
    await explains('必要な設定の判定のテストです。secret のトークンが存在する場合に、モデルの認証を `ok` と判定することを確認します。')
    const settings = givenStepSync('secret のトークンが存在する', () => names(['CLAUDE_CODE_OAUTH_TOKEN'], []))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync('モデルの認証を ok と判定する', () => {
      expect(results.map(result => result.state)).toEqual(['ok'])
    })
  })

  it('Workload Identity Federation の 4 つの変数がそろっている場合は条件を満たし、3 つでは満たさない', async () => {
    await explains('必要な設定の判定のテストです。Workload Identity Federation 用の 4 つの変数がそろっている場合は `ok` と判定し、3 つだけの場合は `missing` と判定することを確認します。')
    const fourVariables = givenStepSync('Workload Identity Federation 用の 4 つの変数がそろっている', () => names([], anthropicVariables))
    const threeVariables = givenStepSync('Workload Identity Federation 用の変数が 3 つしかない', () => names([], anthropicVariables.slice(1)))
    const fourResults = whenStepSync('4 つの変数で必要な設定を判定する', () => evaluateRequirements(requirements, fourVariables))
    const threeResults = whenStepSync('3 つの変数で必要な設定を判定する', () => evaluateRequirements(requirements, threeVariables))
    thenStepSync('4 つなら ok と判定し、3 つなら missing と判定する', () => {
      expect(fourResults[0]?.state).toBe('ok')
      expect(threeResults[0]?.state).toBe('missing')
    })
  })

  it('自前の App の変数と secret が存在しても、モデルの認証の項目だけを返す', async () => {
    await explains('必要な設定の判定のテストです。`PECOT_WORKFLOW_APP_*` の変数と secret が存在する場合も、結果にはモデルの認証の項目だけが含まれることを確認します。')
    const withApp = givenStepSync('自前の App の変数と secret が存在する', () => names(['PECOT_WORKFLOW_APP_PRIVATE_KEY'], ['PECOT_WORKFLOW_APP_CLIENT_ID']))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, withApp))
    thenStepSync('モデルの認証の項目だけを返す', () => {
      expect(results).toEqual([{ name: 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*', state: 'missing' }])
    })
  })

  it('secret の一覧を取得できない場合は、secret に依存する項目を skipped と判定し、不足とは判定しない', async () => {
    await explains('必要な設定の判定のテストです。secret の一覧を取得できなかった場合に、secret に依存する項目を `missing` でなく `skipped` と判定することを確認します。')
    const settings = givenStepSync('secret の一覧を取得できない', () => names(undefined, []))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync('secret に依存する項目を skipped と判定する', () => {
      expect(results.map(result => result.state)).toEqual(['skipped'])
    })
  })

  it('一部の一覧を取得できなくても、取得できた一覧に名前が存在すれば ok と判定する', async () => {
    await explains('必要な設定の判定のテストです。一部の一覧を取得できなくても、取得できた一覧に名前が存在する場合に、`ok` と判定することを確認します。')
    const partial = givenStepSync('一部の一覧を取得できないが、取得できた一覧にトークンの名前が存在する', (): SettingNames => ({ secrets: { names: new Set(['CLAUDE_CODE_OAUTH_TOKEN']), complete: false }, variables: list([]) }))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, partial))
    thenStepSync('ok と判定する', () => {
      expect(results).toEqual([{ name: 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*', state: 'ok' }])
    })
  })

  it('取得できない一覧があっても、取得できた一覧で条件がそろえば ok と判定する', async () => {
    await explains('必要な設定の判定のテストです。取得できない一覧があっても、取得できた一覧で条件がそろう場合に、`ok` と判定することを確認します。')
    const settings = givenStepSync('secret の一覧を取得できないが、取得できた変数の一覧で条件がそろう', () => names(undefined, anthropicVariables))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync('ok と判定する', () => {
      expect(results.map(result => result.state)).toEqual(['ok'])
    })
  })
})

describe('evaluateRequirements（board-sync）', () => {
  const requirements = findWorkflowTemplate('board-sync')?.requirements ?? []

  it.for([
    { name: 'App の変数と secret', secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], state: 'ok' },
    { name: 'PAT の変数と secret', secrets: ['PECOT_BOARD_SYNC_TOKEN'], variables: ['PECOT_BOARD_SYNC_USE_PAT'], state: 'ok' },
    { name: 'App の変数だけ', secrets: [], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], state: 'missing' },
  ])('$name があると、token の組の項目を $state にする', async (row) => {
    await explains(`\`board-sync\` のワークフローの、必要な設定の判定のテストです。${row.name}がある場合に、トークンの組の項目を \`${row.state}\` と判定することを確認します。`)
    const settings = givenStepSync(`${row.name}が存在する`, () => names(row.secrets, row.variables))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync(`トークンの組の項目を ${row.state} と判定する`, () => {
      expect(results.map(result => result.state)).toEqual([row.state])
    })
  })

  it.for([
    { name: 'PAT の secret が登録されている', secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY', 'PECOT_BOARD_SYNC_TOKEN'], state: 'ok' },
    { name: 'PAT の secret が登録されていない', secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], state: 'missing' },
  ])('PAT を使用する設定で $name と、App の鍵があっても、PAT の secret の項目だけを $state にする', async (row) => {
    await explains(`\`board-sync\` のワークフローの、必要な設定の判定のテストです。App の鍵と \`PECOT_BOARD_SYNC_USE_PAT\` が登録済みで、${row.name}場合を扱います。\`PECOT_BOARD_SYNC_TOKEN\` の項目だけを \`${row.state}\` と判定することを確認します。`)
    const settings = givenStepSync(`App の鍵と PECOT_BOARD_SYNC_USE_PAT が登録済みで、${row.name}`, () => names(row.secrets, ['PECOT_WORKFLOW_APP_CLIENT_ID', 'PECOT_BOARD_SYNC_USE_PAT']))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync(`PECOT_BOARD_SYNC_TOKEN の項目だけを ${row.state} と判定する`, () => {
      expect(results).toEqual([{ name: 'secret PECOT_BOARD_SYNC_TOKEN', state: row.state }])
    })
  })

  it('App の鍵があっても、PAT を使用する設定の有無が不明なら、skipped と判定する', async () => {
    await explains('`board-sync` のワークフローの、必要な設定の判定のテストです。App の鍵が登録済みで、`PECOT_BOARD_SYNC_USE_PAT` の登録の有無が不明な場合に、`skipped` と判定することを確認します。')
    const settings = givenStepSync('変数の一覧の一部だけを取得できて、App の鍵の名前がある', (): SettingNames => ({ secrets: list(['PECOT_WORKFLOW_APP_PRIVATE_KEY']), variables: { names: new Set(['PECOT_WORKFLOW_APP_CLIENT_ID']), complete: false } }))
    const results = whenStepSync('必要な設定を判定する', () => evaluateRequirements(requirements, settings))
    thenStepSync('skipped と判定する', () => {
      expect(results.map(result => result.state)).toEqual(['skipped'])
    })
  })
})

const PECOT_ACTION_STEPS = [
  '      - name: Sync the board',
  '        uses: pecotcraft/pecot/actions/board-sync@pecot-actions/v1.2.0',
  '      - uses: pecotcraft/pecot/actions/session-finish@pecot-actions/v1.2.0',
  '        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
  '',
].join('\n')

describe('pecot の action の参照', () => {
  it('タグで pecot の action を指す行から、action の名前とタグを出てくる順に読む', async () => {
    await explains('ワークフローの中の pecot の action の参照を読む `pecotActionReferences` のテストです。タグで pecot の action を指す行から、action の名前とタグを出現順に返し、ほかの action の行は含めないことを確認します。')
    const text = givenStepSync('pecot の action とほかの action を指す行を含むワークフローがある', () => PECOT_ACTION_STEPS)
    const references = whenStepSync('pecot の action の参照を読む', () => pecotActionReferences(text))
    thenStepSync('action の名前とタグを出現順に返し、ほかの action の行は含めない', () => {
      expect(references).toEqual([
        { action: 'board-sync', tag: 'pecot-actions/v1.2.0' },
        { action: 'session-finish', tag: 'pecot-actions/v1.2.0' },
      ])
    })
  })

  it('タグを SHA に直し、行の末尾にタグのコメントを付ける。ほかの行は変えない', async () => {
    await explains('pecot の action のタグを固定する `pinPecotActions` のテストです。タグを commit の SHA に置き換えて行の末尾にタグのコメントを付け、ほかの行は変更しないことを確認します。')
    const sha = givenStepSync('40 文字の SHA がある', () => 'a'.repeat(40))
    const pinned = whenStepSync('pecot の action のタグを SHA に固定する', () => pinPecotActions(PECOT_ACTION_STEPS, () => sha))
    thenStepSync('タグを SHA に置き換えて行の末尾にタグのコメントを付け、ほかの行は変えない', () => {
      expect(pinned).toBe([
        '      - name: Sync the board',
        `        uses: pecotcraft/pecot/actions/board-sync@${sha} # pecot-actions/v1.2.0`,
        `      - uses: pecotcraft/pecot/actions/session-finish@${sha} # pecot-actions/v1.2.0`,
        '        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
        '',
      ].join('\n'))
    })
  })

  it.for([
    { name: 'タグの参照', text: '        uses: pecotcraft/pecot/actions/board-sync@pecot-actions/v1.2.0', expected: true },
    { name: 'SHA の参照', text: `        uses: pecotcraft/pecot/actions/board-sync@${'b'.repeat(40)} # pecot-actions/v1.2.0`, expected: true },
    { name: 'このリポの参照', text: '        uses: ./actions/board-sync', expected: true },
    { name: 'npx の行', text: '        run: npx -y --prefix=/ @pecot/workflow-mcp@latest board sync', expected: false },
  ])('$name を hasPecotActionStep が $expected と読む', async (row) => {
    await explains(`pecot の action を呼ぶ step の有無を判定する \`hasPecotActionStep\` のテストです。${row.name}の行の場合に、\`${String(row.expected)}\` を返すことを確認します。`)
    const line = givenStepSync(`${row.name}の行がある`, () => row.text)
    const hasStep = whenStepSync('pecot の action を呼ぶ step の有無を判定する', () => hasPecotActionStep(line))
    thenStepSync(`${String(row.expected)} を返す`, () => {
      expect(hasStep).toBe(row.expected)
    })
  })

  it('npx で @pecot/workflow-mcp を呼ぶ行を返し、コメントの行は返さない', async () => {
    await explains('`npx` で `@pecot/workflow-mcp` を呼ぶ行を探す `npxWorkflowMcpLines` のテストです。`npx` で呼ぶ行だけを返し、コメントの行は含めないことを確認します。')
    const text = givenStepSync('npx で呼ぶ行とコメントの行を含む本文がある', () => [
      '      # npx @pecot/workflow-mcp was used before',
      '        run: npx -y --prefix=/ @pecot/workflow-mcp@latest board sync',
      '          npx -y @pecot/workflow-mcp@next review finish "$PR"',
    ].join('\n'))
    const lines = whenStepSync('npx で呼ぶ行を探す', () => npxWorkflowMcpLines(text))
    thenStepSync('npx で呼ぶ行だけを返し、コメントの行は返さない', () => {
      expect(lines).toEqual([
        '        run: npx -y --prefix=/ @pecot/workflow-mcp@latest board sync',
        '          npx -y @pecot/workflow-mcp@next review finish "$PR"',
      ])
    })
  })
})
