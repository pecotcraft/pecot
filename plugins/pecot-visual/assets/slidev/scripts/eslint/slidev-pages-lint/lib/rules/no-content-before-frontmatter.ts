import type { Rule } from 'eslint';
import { splitSlides, startsBeforeFrontmatter } from '../utils/slide-splitter.ts';

export function hasContentBeforeFrontmatter(text: string): boolean {
  return startsBeforeFrontmatter(splitSlides(text));
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow content before frontmatter in Slidev pages directory',
      recommended: true,
    },
    schema: [],
    messages: {
      contentBeforeFrontmatter:
        'content before the frontmatter (---) becomes a separate slide (fix: place the frontmatter at the top of the file)',
    },
  },

  create(context) {
    function checkForContentBeforeFrontmatter(node: Rule.Node) {
      const sourceCode = context.sourceCode;
      let text: string;
      try {
        text = sourceCode.getText();
      } catch {
        return;
      }

      if (hasContentBeforeFrontmatter(text)) {
        context.report({
          node,
          messageId: 'contentBeforeFrontmatter',
        });
      }
    }

    return {
      root: checkForContentBeforeFrontmatter,
      Program: checkForContentBeforeFrontmatter,
    } as unknown as Rule.RuleListener;
  },
};

export default rule;
