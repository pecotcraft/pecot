import type { Rule } from 'eslint';
import { splitSlides } from '../utils/slide-splitter.ts';

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Enforce one slide per file in Slidev pages directory',
      recommended: true,
    },
    schema: [],
    messages: {
      multipleSlides:
        'multiple slides in one file (fix: use one slide per file under pages/)',
    },
  },

  create(context) {
    function checkForMultipleSlides(node: Rule.Node) {
      const sourceCode = context.sourceCode;
      let text: string;
      try {
        text = sourceCode.getText();
      } catch {
        return;
      }

      if (splitSlides(text).filter(({ frontmatter }) => frontmatter !== null).length >= 2) {
        context.report({
          node,
          messageId: 'multipleSlides',
        });
      }
    }

    return {
      root: checkForMultipleSlides,
      Program: checkForMultipleSlides,
    } as unknown as Rule.RuleListener;
  },
};

export default rule;
