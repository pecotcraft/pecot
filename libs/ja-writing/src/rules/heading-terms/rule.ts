// 規則「項目名の造語」。項目名（見出し・表のセル・箇条書きの先頭の太字）の語が、比べる先の文書で使われているかを調べる。
// 報告の読み方と言い換えは .claude/skills/japanese-writing/references/heading-terms-check.md にある。
import type { TxtDocumentNode } from '@textlint/ast-node-types'
import type { TextlintRuleModule } from '@textlint/types'
import { findResource, missingMessage } from '../../resources.ts'
import { itemNamesOf } from '../../text/item-names.ts'
import { missingTermsOf } from './detect.ts'
import { openTerms } from './terms.ts'
import type { Terms } from './terms.ts'

export const RESOURCE = 'heading-terms'

export interface Source {
  // 導入先。導入されていなければ undefined
  readonly root: string | undefined
  readonly open: (root: string) => Terms
}

export const defaultSource: Source = {
  get root() {
    return findResource(RESOURCE)
  },
  open: openTerms,
}

function messageOf(name: string, missing: readonly string[]): string {
  return `The item name "${name}" uses words not found in the reference documents: ${missing.map(term => `"${term}"`).join(', ')}. Use a term that those documents use.`
}

export function createRule(source: Readonly<Source>): TextlintRuleModule {
  return (context) => {
    const { Syntax, RuleError, report } = context
    const check = async (document: TxtDocumentNode): Promise<void> => {
      const names = itemNamesOf(document)
      if (names.length === 0) return
      const root = source.root
      if (root === undefined) {
        report(document, new RuleError(missingMessage('The reference list for item names', RESOURCE)))
        return
      }
      const terms = source.open(root)
      for (const name of names) {
        const missing = await missingTermsOf(name.text, terms)
        if (missing.length > 0) report(name.node, new RuleError(messageOf(name.text, missing)))
      }
    }
    return {
      [Syntax.DocumentExit]: check,
    }
  }
}

export default createRule(defaultSource)
