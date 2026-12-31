import path from 'path';
import { isMap, isScalar, parseDocument } from 'yaml';
import { splitSlides, type Frontmatter } from './slide-splitter.ts';

export interface PageSource {
  value: string;
  /** src の行番号（1 始まり） */
  line: number;
}

function readSource({ text, line }: Frontmatter): PageSource | null {
  // 文書の全体は値に変換しない。`title: **売上**` のような項目があると、変換が例外になる。
  const { contents } = parseDocument(text);
  if (!isMap(contents)) {
    return null;
  }
  for (const { key, value } of contents.items) {
    if (isScalar(key) && key.value === 'src' && isScalar(value) && typeof value.value === 'string' && value.value !== '') {
      const before = text.slice(0, key.range?.[0] ?? 0);
      return { value: value.value, line: line + before.split('\n').length - 1 };
    }
  }
  return null;
}

export function readSources(text: string): PageSource[] {
  return splitSlides(text)
    .map(({ frontmatter }) => (frontmatter === null ? null : readSource(frontmatter)))
    .filter((source) => source !== null);
}

/** スライドの番号（`#1`）を除いた、ページのファイルのパスを返す */
export function toPagePath(source: string): string {
  return source.split('#')[0];
}

export function resolvePagePath(slidesDirectory: string, source: string): string {
  const pagePath = toPagePath(source);
  return path.resolve(slidesDirectory, pagePath.startsWith('/') ? pagePath.slice(1) : pagePath);
}
