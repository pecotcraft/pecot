import { BeforeStep, defineStep } from '@cucumber/cucumber'
import { PickleStepType } from '@cucumber/messages'

import { copyPlugin } from '../../infra/copy-plugin.js'
import { REPO_ROOT } from '../run-directory.js'
import { matchEvalContexts } from './context.js'
import type { EvalWorld } from './world.js'

BeforeStep(function (this: EvalWorld, { pickleStep }) {
  this.currentStep = pickleStep
})

function applyContext(world: EvalWorld, text: string, documentString: string | undefined): void {
  const [matched, ...others] = matchEvalContexts(text)
  if (matched === undefined) throw new Error(`この Given の文に合う準備がありません: ${text}`)
  if (others.length > 0) throw new Error(`この Given の文に合う準備が ${String(others.length + 1)} つあります: ${text}`)
  matched.handler({
    loadPlugin: (name) => {
      world.pluginCopies.push({ name, path: copyPlugin({ repoRoot: REPO_ROOT, name, runDirectory: world.runDirectory }) })
    },
    addScaffold: (name, script) => {
      world.scaffolds.push({ name, script })
    },
    addMocks: (directory) => {
      world.mockDirectories.push(directory)
    },
    addMock: (server, tool, content) => {
      world.mocks.push({ server, tool, content })
    },
    appendSystemPrompt: (text) => {
      world.systemPrompts.push(text)
    },
    addHistory: (turns) => {
      world.history.push(...turns)
    },
  }, matched.captures, documentString)
  world.givens.push(text)
}

function collect(world: EvalWorld, text: string): void {
  const step = world.currentStep
  if (step?.argument?.dataTable !== undefined) throw new Error(`@eval の Scenario の step は表を受け取りません: ${text}`)
  const documentString = step?.argument?.docString?.content
  switch (step?.type) {
    case PickleStepType.CONTEXT: {
      applyContext(world, text, documentString)
      return
    }
    case PickleStepType.ACTION: {
      if (documentString === undefined) throw new Error(`When には依頼の文を doc string で書いてください: ${text}`)
      if (world.request !== undefined) throw new Error('@eval の Scenario の When は 1 つにしてください')
      world.request = documentString
      return
    }
    case PickleStepType.OUTCOME: {
      world.outcomes.push({ text, docString: documentString })
      return
    }
    case PickleStepType.UNKNOWN:
    case undefined: {
      throw new Error(`Given・When・Then のどれでもない step です: ${text}`)
    }
  }
}

// Cucumber.js は文だけで定義を照合するので、文の全体に合う 1 つの定義で受け、種類は BeforeStep の pickleStep で振り分ける。
// doc string の無い step では、2 つ目の引数に callback が渡る
function isCallback(value: unknown): value is (error?: unknown) => void {
  return typeof value === 'function'
}

defineStep(/^(.+)$/, function (this: EvalWorld, text: string, documentStringOrDone: unknown) {
  const done = isCallback(documentStringOrDone) ? documentStringOrDone : undefined
  try {
    collect(this, text)
  }
  catch (error) {
    if (done === undefined) throw error
    done(error)
    return
  }
  done?.()
})
