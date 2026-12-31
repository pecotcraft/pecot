import type { Rule } from 'eslint';
import { splitSlides, startsBeforeFrontmatter, type Separator } from '../utils/slide-splitter.ts';

function findExtraSlideSeparators(text: string): Separator[] {
  const slides = splitSlides(text);
  // frontmatter の前の内容による分割は、no-content-before-frontmatter が報告する。
  const reported = slides.slice(startsBeforeFrontmatter(slides) ? 2 : 1);
  return reported.map(({ separator }) => separator).filter((separator) => separator !== null);
}

export function findExtraSeparators(text: string): number[] {
  return findExtraSlideSeparators(text).map(({ line }) => line);
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow lines that start with a triple hyphen and split the page into slides',
      recommended: true,
    },
    schema: [],
    messages: {
      tripleHyphenInFrontmatter:
        '`{{separator}}` (line {{line}}) starts a new slide, because Slidev reads it as a slide separator ' +
        '(fix: remove `{{separator}}`)',
    },
  },

  create(context) {
    function checkForTripleHyphen(node: Rule.Node) {
      const sourceCode = context.sourceCode;
      let text: string;
      try {
        text = sourceCode.getText();
      } catch {
        return;
      }

      for (const { line, marker } of findExtraSlideSeparators(text)) {
        context.report({
          node,
          messageId: 'tripleHyphenInFrontmatter',
          data: { line: String(line), separator: marker },
        });
      }
    }

    return {
      root: checkForTripleHyphen,
      Program: checkForTripleHyphen,
    } as unknown as Rule.RuleListener;
  },
};

export default rule;
