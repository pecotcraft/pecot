// スキルの frontmatter に置く hooks（ExitPlanMode の PostToolUse）の検証。
import { accessSync, constants, globSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'
import { compareStrings } from '../parity/baseline.js'
import { asRecord, frontmatter } from './_helpers/frontmatter.js'
import { pluginRoot } from './_helpers/documents.js'

const PREFIX = '"${CLAUDE_PLUGIN_ROOT}"/hooks/post-tool-use-exit-plan-mode.sh'
const WITH_HOOKS: Readonly<Record<string, string>> = { 'w-active': '--mode=active', 'w-quick': '--mode=quick' }

function skillFile(name: string): string {
  return path.join(pluginRoot, 'skills', name, 'SKILL.md')
}

function asArray(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new TypeError('配列ではありません')
  return value
}

describe('スキルの frontmatter のフック', () => {
  for (const [name, mode] of Object.entries(WITH_HOOKS)) {
    describe(`skill ${name}`, () => {
      const hooks = asRecord(frontmatter(skillFile(name))['hooks'])

      it('PostToolUse だけを持ち、1 組で ExitPlanMode に一致する', async () => {
        await explains(`スキル \`${name}\` の frontmatter の hooks のテストです。\`PostToolUse\` だけを持ち、その 1 組のマッチャーが \`ExitPlanMode\` だけに一致することを確認します。`)
        const groups = stepSync('hooks の PostToolUse の組を読む', () => asArray(hooks['PostToolUse']))
        stepSync('PostToolUse だけで、1 組が ExitPlanMode に一致することを確かめる', () => {
          expect(Object.keys(hooks)).toEqual(['PostToolUse'])
          expect(groups).toHaveLength(1)
          const group = asRecord(groups[0])
          expect(group['matcher']).toBe('ExitPlanMode')
          expect(String(group['matcher'])).not.toContain('|')
        })
      })

      it('handler は 1 つで、once: true の command', async () => {
        await explains('ハンドラーの設定のテストです。ハンドラーが 1 つだけで、`type` が `command`、`once` が `true`、`timeout` が 10 であることを確認します。')
        const handlers = stepSync('PostToolUse の組から、ハンドラーを読む', () => asArray(asRecord(asArray(hooks['PostToolUse'])[0])['hooks']))
        stepSync('ハンドラーが 1 つで、command・once・timeout の設定であることを確かめる', () => {
          expect(handlers).toHaveLength(1)
          const handler = asRecord(handlers[0])
          expect(handler['type']).toBe('command')
          expect(handler['once']).toBe(true)
          expect(handler['timeout']).toBe(10)
        })
      })

      it('command は固定の接頭辞で始まり、スキルごとの --mode で終わる', async () => {
        await explains(`ハンドラーの \`command\` のテストです。\`post-tool-use-exit-plan-mode.sh\` の呼び出しの後ろに \`${mode}\` が付いた文字列と一致し、\`CLAUDE_SKILL_DIR\` を含まないことを確認します。`)
        const command = stepSync('ハンドラーの command を読む', () => {
          const group = asRecord(asArray(hooks['PostToolUse'])[0])
          return String(asRecord(asArray(group['hooks'])[0])['command'])
        })
        stepSync('command が接頭辞と --mode で作る文字列に一致することを確かめる', () => {
          expect(command).toBe(`${PREFIX} ${mode}`)
          expect(command).not.toContain('CLAUDE_SKILL_DIR')
        })
      })

      it('command の指すスクリプトが存在し、実行権限を持つ', async () => {
        await explains('ハンドラーのスクリプトのテストです。`hooks/post-tool-use-exit-plan-mode.sh` が存在し、実行権限を持つことを確認します。')
        const script = path.join(pluginRoot, 'hooks', 'post-tool-use-exit-plan-mode.sh')
        stepSync('スクリプトの実行権限を確かめる', () => {
          expect(() => {
            accessSync(script, constants.X_OK)
          }).not.toThrow()
        })
      })
    })
  }

  it('ほかのスキルは hooks を持たない', async () => {
    await explains('`w-active` と `w-quick` 以外のスキルのテストです。ほかのすべての `SKILL.md` の frontmatter に `hooks` が含まれないことを確認します。')
    const others = stepSync('hooks を持つスキル以外の SKILL.md を集める', () => globSync('skills/*/SKILL.md', { cwd: pluginRoot })
      .toSorted(compareStrings)
      .filter(file => !Object.keys(WITH_HOOKS).includes(path.basename(path.dirname(file)))))
    const offenders = stepSync('各 SKILL.md の frontmatter を読み、hooks を持つものを集める', () => others.filter(file => 'hooks' in frontmatter(path.join(pluginRoot, file))))
    stepSync('hooks を持つものが無いことを確かめる', () => {
      expect(others.length).toBeGreaterThan(0)
      expect(offenders).toEqual([])
    })
  })
})
