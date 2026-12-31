import type { Rule } from 'eslint';
import fs from 'fs';
import path from 'path';
import { resolveFilename } from '../utils/page-file.ts';
import { readSources, resolvePagePath, toPagePath } from '../utils/page-sources.ts';

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow src references to non-existent page files in slides.md',
      recommended: true,
    },
    schema: [],
    messages: {
      missingPage: 'file referenced by src: does not exist: {{filePath}}',
    },
  },

  create(context) {
    function check(node: Rule.Node) {
      const filePath = resolveFilename(context);
      const sourceCode = context.sourceCode;
      let text: string;
      try {
        text = sourceCode.getText();
      } catch {
        return;
      }

      const slidesDir = path.dirname(path.resolve(filePath));

      for (const { value, line } of readSources(text)) {
        if (!fs.existsSync(resolvePagePath(slidesDir, value))) {
          context.report({
            node,
            loc: { line, column: 0 },
            messageId: 'missingPage',
            data: { filePath: toPagePath(value) },
          });
        }
      }
    }

    return {
      root: check,
      Program: check,
    } as unknown as Rule.RuleListener;
  },
};

export default rule;
