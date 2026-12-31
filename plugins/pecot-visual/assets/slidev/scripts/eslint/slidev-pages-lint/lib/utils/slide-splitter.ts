// @slidev/parser の parseSync と同じ条件で、Markdown をスライドに分割する。
// 結果が一致するかは、tests/slide-splitter.test.ts で確認する。

const FRONTMATTER_REGEX = /^---.*\r?\n([\s\S]*?)---/;
const YAML_CODE_BLOCK_REGEX = /^\s*```ya?ml([\s\S]*?)```/;
const CLOSING_LENGTH = 3;

export interface Frontmatter {
  text: string;
  /** text の先頭の行番号（1 始まり） */
  line: number;
}

export interface Separator {
  /** 行番号（1 始まり） */
  line: number;
  /** 行の先頭に続くハイフン */
  marker: string;
}

export interface Slide {
  /** スライドの行の範囲（0 始まり。end の行は含まない） */
  start: number;
  end: number;
  /** スライドの始まりの区切り。1 枚目のスライドでは null */
  separator: Separator | null;
  frontmatter: Frontmatter | null;
}

function staysInHtmlComment(line: string, inHtmlComment: boolean): boolean {
  let inside = inHtmlComment;
  let cursor = 0;
  while (cursor < line.length) {
    const found = line.indexOf(inside ? '-->' : '<!--', cursor);
    if (found === -1) {
      return inside;
    }
    cursor = found + (inside ? 3 : 4);
    inside = !inside;
  }
  return inside;
}

function readFrontmatter(lines: readonly string[], start: number): Frontmatter | null {
  const content = lines.join('\n');
  const match = FRONTMATTER_REGEX.exec(content) ?? YAML_CODE_BLOCK_REGEX.exec(content);
  if (!match) {
    return null;
  }
  const before = match[0].slice(0, match[0].length - CLOSING_LENGTH - match[1].length);
  return { text: match[1], line: start + before.split('\n').length };
}

function findClosingFence(lines: readonly string[], opening: number): number {
  const fence = /^\s*`+/.exec(lines[opening])?.[0] ?? '';
  const closing = lines.findIndex((line, index) => index > opening && line.startsWith(fence));
  return closing === -1 ? opening : closing;
}

export function splitSlides(text: string): Slide[] {
  if (typeof text !== 'string') {
    return [];
  }

  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const slides: Slide[] = [];
  let start = 0;
  let separatorIndex = 0;
  let inHtmlComment = false;

  const toSeparator = (index: number): Separator => ({
    line: index + 1,
    marker: /^-+/.exec(lines[index])?.[0] ?? '',
  });
  const close = (end: number): void => {
    if (start === end) {
      return;
    }
    slides.push({
      start,
      end,
      separator: slides.length === 0 ? null : toSeparator(separatorIndex),
      frontmatter: readFrontmatter(lines.slice(start, end), start),
    });
    start = end + 1;
    separatorIndex = end;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inHtmlComment) {
      inHtmlComment = staysInHtmlComment(line, true);
    } else if (line.startsWith('---')) {
      close(i);
      if (line[3] !== '-' && lines[i + 1]?.trim()) {
        start = i;
        separatorIndex = i;
        i += 1;
        while (i < lines.length && lines[i].trimEnd() !== '---') {
          i += 1;
        }
      }
    } else if (line.trimStart().startsWith('```')) {
      i = findClosingFence(lines, i);
    } else {
      inHtmlComment = staysInHtmlComment(line, false);
    }
  }
  if (start < lines.length) {
    close(lines.length);
  }

  return slides;
}

export function startsBeforeFrontmatter(slides: readonly Slide[]): boolean {
  return slides.length > 1 && slides[0].frontmatter === null && slides[1].frontmatter !== null;
}
