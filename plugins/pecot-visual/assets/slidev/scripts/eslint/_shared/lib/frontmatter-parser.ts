import * as yaml from 'js-yaml';

const SEPARATOR_REGEX = /^---\s*$/;

export function extractFrontmatterText(text: string): string | null {
  if (typeof text !== 'string' || text.length === 0) {
    return null;
  }

  const lines = text.split('\n');

  if (!SEPARATOR_REGEX.test(lines[0])) {
    return null;
  }

  for (let i = 1; i < lines.length; i++) {
    if (SEPARATOR_REGEX.test(lines[i])) {
      const yamlLines = lines.slice(1, i);
      return yamlLines.join('\n');
    }
  }

  return null;
}

export function parseFrontmatter(text: string): unknown {
  const yamlText = extractFrontmatterText(text);
  if (yamlText === null) {
    return null;
  }

  try {
    const result = yaml.load(yamlText);
    if (result === null || result === undefined || typeof result !== 'object' || Array.isArray(result)) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}

export interface FrontmatterError {
  // ファイルの先頭を 1 とした行番号
  line: number;
  reason: string;
}

/**
 * ほかの規則は、parseFrontmatter が null を返すファイルを検査しない。null の原因のうち、書き手の誤りだけを返す。
 * `---` の次の行が空行の場合は、Slidev が frontmatter として扱わないので、誤りにしない。空の frontmatter も誤りにしない。
 */
export function findFrontmatterError(text: string): FrontmatterError | null {
  const lines = text.split('\n');
  if (!SEPARATOR_REGEX.test(lines[0]) || (lines[1] ?? '').trim() === '') {
    return null;
  }

  const yamlText = extractFrontmatterText(text);
  if (yamlText === null) {
    return { line: 1, reason: 'the frontmatter has no closing `---`' };
  }
  // js-yaml は、空の入力とコメントだけの入力を誤りにする
  if (yamlText.split('\n').every((line) => /^\s*(#|$)/.test(line))) {
    return null;
  }

  try {
    const result = yaml.load(yamlText);
    if (result === null || result === undefined || (typeof result === 'object' && !Array.isArray(result))) {
      return null;
    }
    return { line: 2, reason: 'the frontmatter is not a mapping of names to values' };
  } catch (error) {
    if (!(error instanceof yaml.YAMLException)) {
      throw error;
    }
    // 閉じない引用符の位置は、YAML の最後の行の次になることがある
    const lastLine = yamlText.split('\n').length - 1;
    return { line: Math.min(error.mark?.line ?? 0, lastLine) + 2, reason: error.reason };
  }
}

export type FrontmatterBase = { layout?: string; [k: string]: unknown };
