/**
 * Models sometimes leave short arithmetic expressions unquoted in JSON values
 * (e.g. `"from":[-u,0]` or `"x":-u/2`). Those are not valid JSON even though
 * the diagram schema accepts them as expression strings once quoted.
 *
 * This preprocessor only quotes unquoted bare tokens in value positions and
 * drops trailing commas outside strings. Every resulting string still goes
 * through the normal field/expression validation; nothing is evaluated here.
 */
export function normalizeLooseJson(raw: string): string {
  let out = '';
  let i = 0;
  const n = raw.length;
  let prev = '';
  while (i < n) {
    const ch = raw[i];
    if (ch === '"') {
      const start = i++;
      while (i < n) {
        if (raw[i] === '\\') {
          i += 2;
          continue;
        }
        if (raw[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      out += raw.slice(start, i);
      prev = '"';
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      out += ch;
      i++;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < n && /\s/.test(raw[j])) j++;
      if (j < n && (raw[j] === ']' || raw[j] === '}')) {
        i++;
        continue;
      }
      out += ch;
      i++;
      prev = ',';
      continue;
    }
    if (prev === ':' || prev === ',' || prev === '[') {
      const rest = raw.slice(i);
      const literal = /^(?:true|false|null)(?=[\s,\]}]|$)/.exec(rest);
      if (literal) {
        out += literal[0];
        i += literal[0].length;
        prev = 'value';
        continue;
      }
      const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?=[\s,\]}]|$)/.exec(rest);
      if (number) {
        out += number[0];
        i += number[0].length;
        prev = 'value';
        continue;
      }
      if (ch === '{' || ch === '[') {
        out += ch;
        i++;
        prev = ch;
        continue;
      }
      let j = i;
      let depth = 0;
      while (j < n) {
        const c = raw[j];
        if (c === '\n' || c === '\r') break;
        if (c === '(') {
          depth++;
          j++;
          continue;
        }
        if (c === ')') {
          if (depth > 0) depth--;
          j++;
          continue;
        }
        if (depth === 0) {
          if (c === ',' || c === ']' || c === '}') break;
          if (/\s/.test(c)) {
            let k = j;
            while (k < n && /\s/.test(raw[k]) && raw[k] !== '\n' && raw[k] !== '\r') k++;
            if (k >= n || raw[k] === ',' || raw[k] === ']' || raw[k] === '}' || raw[k] === '\n' || raw[k] === '\r') {
              j = k;
              break;
            }
            j = k;
            continue;
          }
        }
        j++;
      }
      const token = raw.slice(i, j).trim();
      if (!token) {
        out += ch;
        i++;
        prev = ch;
        continue;
      }
      out += JSON.stringify(token);
      i = j;
      prev = 'value';
      continue;
    }
    out += ch;
    i++;
    prev = ch;
  }
  return out;
}

export function parseLooseJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const normalized = normalizeLooseJson(trimmed);
  try {
    return JSON.parse(normalized);
  } catch (error) {
    const start = normalized.indexOf('{');
    const end = normalized.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(normalized.slice(start, end + 1));
    throw error;
  }
}
