export type CodeLanguage = 'ts' | 'py' | 'json' | 'md' | 'html' | 'css' | 'rs' | 'sh' | 'plain';

export type TokenKind = 'keyword' | 'string' | 'comment' | 'number' | 'key' | 'heading' | 'plain';

export interface HighlightToken {
  kind: TokenKind;
  text: string;
}

const KEYWORDS: Record<Exclude<CodeLanguage, 'plain' | 'md' | 'json'>, Set<string>> = {
  ts: new Set([
    'const', 'let', 'var', 'function', 'return', 'async', 'await', 'import', 'export', 'from',
    'default', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'try',
    'catch', 'finally', 'throw', 'new', 'class', 'extends', 'implements', 'interface', 'type',
    'enum', 'true', 'false', 'null', 'undefined', 'void', 'typeof', 'as', 'in', 'of',
  ]),
  py: new Set([
    'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and', 'or',
    'import', 'from', 'as', 'try', 'except', 'finally', 'with', 'async', 'await', 'yield',
    'True', 'False', 'None', 'pass', 'break', 'continue', 'lambda', 'raise',
  ]),
  rs: new Set([
    'fn', 'let', 'mut', 'pub', 'struct', 'enum', 'impl', 'trait', 'use', 'mod', 'match', 'if',
    'else', 'for', 'while', 'loop', 'return', 'async', 'await', 'true', 'false', 'Some', 'None',
    'Ok', 'Err', 'self', 'Self', 'const', 'static', 'where',
  ]),
  sh: new Set([
    'if', 'then', 'else', 'fi', 'for', 'do', 'done', 'while', 'case', 'esac', 'function',
    'export', 'local', 'return', 'echo', 'exit', 'true', 'false',
  ]),
  html: new Set(['doctype', 'html', 'head', 'body', 'div', 'span', 'script', 'style', 'meta', 'link']),
  css: new Set(['import', 'media', 'keyframes', 'from', 'to', 'important']),
};

export function detectLanguageFromFilename(name: string, mime?: string): CodeLanguage {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'ts';
  if (ext === 'py') return 'py';
  if (ext === 'json' || mime === 'application/json') return 'json';
  if (ext === 'md' || ext === 'markdown' || mime === 'text/markdown') return 'md';
  if (ext === 'html' || ext === 'htm' || ext === 'xml' || ext === 'svg') return 'html';
  if (ext === 'css' || ext === 'scss') return 'css';
  if (ext === 'rs') return 'rs';
  if (['sh', 'bash', 'zsh', 'ps1'].includes(ext)) return 'sh';
  return 'plain';
}

export function isEditableTextFile(name: string, mime: string): boolean {
  if (mime.startsWith('text/') || mime === 'application/json') return true;
  return detectLanguageFromFilename(name, mime) !== 'plain';
}

export function tokenizeLine(line: string, lang: CodeLanguage): HighlightToken[] {
  if (lang === 'plain' || !line) {
    return [{ kind: 'plain', text: line }];
  }

  if (lang === 'md') {
    if (/^\s*#{1,6}\s/.test(line)) {
      return [{ kind: 'heading', text: line }];
    }
    if (/^\s*(>|```|- |\* |\d+\. )/.test(line)) {
      return [{ kind: 'keyword', text: line }];
    }
  }

  const tokens: HighlightToken[] = [];
  const kwSet = lang !== 'md' && lang !== 'json' ? KEYWORDS[lang] : null;
  const hashComment = lang === 'py' || lang === 'sh';
  let i = 0;

  const push = (kind: TokenKind, text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else tokens.push({ kind, text });
  };

  while (i < line.length) {
    // Line comments
    if (!hashComment && line[i] === '/' && line[i + 1] === '/') {
      push('comment', line.slice(i));
      break;
    }
    if (hashComment && line[i] === '#') {
      push('comment', line.slice(i));
      break;
    }

    // Quoted strings (and JSON keys)
    if (line[i] === '"' || line[i] === "'" || line[i] === '`') {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\' && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const str = line.slice(i, j);
      const rest = line.slice(j);
      if (lang === 'json' && /^\s*:/.test(rest)) {
        push('key', str);
      } else {
        push('string', str);
      }
      i = j;
      continue;
    }

    // Numbers
    if (/\d/.test(line[i]) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[\d._xXa-fA-F]/.test(line[j])) j++;
      push('number', line.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_$]/.test(line[i])) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (kwSet && kwSet.has(word)) {
        push('keyword', word);
      } else {
        push('plain', word);
      }
      i = j;
      continue;
    }

    push('plain', line[i]);
    i++;
  }

  return tokens;
}
