import type { Rule } from 'eslint';
import { findFrontmatterError } from '@v-slidev/eslint-shared';
import { isReferenceFile, resolveFilename } from '../utils/page-file.ts';

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require the frontmatter to be valid YAML, because the other rules skip a file they cannot parse',
      recommended: true,
    },
    schema: [],
    messages: {
      invalidFrontmatter:
        'cannot parse the frontmatter as YAML: {{reason}} ' +
        '(fix: correct the YAML; enclose a value that contains ": " in quotes, such as heading: "A: B")',
    },
  },

  create(context) {
    function check(node: Rule.Node) {
      if (isReferenceFile(resolveFilename(context))) {
        return;
      }
      const error = findFrontmatterError(context.sourceCode.getText());
      if (error === null) {
        return;
      }
      context.report({
        node,
        loc: { line: error.line, column: 0 },
        messageId: 'invalidFrontmatter',
        data: { reason: error.reason },
      });
    }

    return {
      root: check,
      Program: check,
    } as unknown as Rule.RuleListener;
  },
};

export default rule;
