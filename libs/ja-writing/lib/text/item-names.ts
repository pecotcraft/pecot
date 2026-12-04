// 項目名（見出し・表のセル・箇条書きの先頭の太字）の文字列と、そのノードを返す。
import type { TxtNode, TxtParentNode } from '@textlint/ast-node-types'
import { StringSource } from 'textlint-util-to-string'

export interface ItemName {
  readonly kind: 'Header' | 'TableCell' | 'Strong'
  readonly text: string
  readonly node: TxtParentNode
}

function isParent(node: Readonly<TxtNode>): node is TxtParentNode {
  return 'children' in node && Array.isArray(node.children)
}

function textOf(node: Readonly<TxtParentNode>): string {
  return new StringSource(node).toString().trim()
}

// 箇条書きの項目の、最初の段落の先頭にある太字
function leadingStrong(item: Readonly<TxtParentNode>): TxtParentNode | undefined {
  const paragraph = item.children.at(0)
  if (paragraph?.type !== 'Paragraph' || !isParent(paragraph)) return undefined
  const first = paragraph.children.at(0)
  return first?.type === 'Strong' && isParent(first) ? first : undefined
}

export function itemNamesOf(root: Readonly<TxtParentNode>): ItemName[] {
  const names: ItemName[] = []
  const visit = (node: Readonly<TxtNode>): void => {
    if (!isParent(node)) return
    if (node.type === 'Header' || node.type === 'TableCell') {
      names.push({ kind: node.type, text: textOf(node), node })
      return
    }
    if (node.type === 'ListItem') {
      const strong = leadingStrong(node)
      if (strong) names.push({ kind: 'Strong', text: textOf(strong), node: strong })
    }
    for (const child of node.children) visit(child)
  }
  visit(root)
  return names.filter(name => name.text !== '')
}
