// textlint が規則に渡す Markdown の文書のノードを返す。
import type { TxtDocumentNode } from '@textlint/ast-node-types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'

export async function parseMarkdown(text: string): Promise<TxtDocumentNode> {
  let document: TxtDocumentNode | undefined
  const descriptor = createTextlintKernelDescriptor({
    testName: 'capture',
    testRuleDefinition: context => ({
      [context.Syntax.Document]: (node) => {
        document = node
      },
    }),
  })
  await createTestLinter(descriptor).lintText(text, '.md')
  if (document === undefined) throw new Error('文書のノードがありません')
  return document
}
