/**
 * Tolerant JSON preprocessor for AI-emitted declarative visual specs (`lo-diagram` / `lo-scene3d`).
 * Handles common LLM formatting quirks safely before normal schema validation:
 * - Strips JS comments (`// ...`, `/* ... *\/`) outside strings
 * - Quotes unquoted arithmetic expression values (e.g. `"from": [-u, 0]`, `"x": -u/2`)
 * - Quotes unquoted identifier keys (e.g. `{kind: "point", x: 0}`)
 * - Converts single-quoted string literals when needed
 * - Drops trailing commas and normalizes full-width commas/colons outside strings
 * - Replaces bare `NaN` / `Infinity` tokens with `null`
 * Nothing is evaluated here; all parsed values still go through strict security & schema checks.
 */

function stripCommentsAndFullwidth(raw: string): string {
  let out = '';
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const ch = raw[i];
    if (ch === '"') {
      const start = i++;
      while (i < n) {
        if (raw[i] === '\\') { i += 2; continue; }
        if (raw[i] === '"') { i++; break; }
        i++;
      }
      out += raw.slice(start, i);
      continue;
    }
    // Single-line comment
    if (ch === '/' && raw[i + 1] === '/') {
      i += 2;
      while (i < n && raw[i] !== '\n' && raw[i] !== '\r') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && raw[i + 1] === '*') {
      i += 2;
      while (i < n && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i = Math.min(n, i + 2);
      continue;
    }
    if (ch === '，') { out += ','; i++; continue; }
    if (ch === '：') { out += ':'; i++; continue; }
    out += ch;
    i++;
  }
  return out;
}

export function normalizeLooseJson(raw: string): string {
  const cleaned = stripCommentsAndFullwidth(raw);
  let out = '';
  let i = 0;
  const n = cleaned.length;
  let prev = '';
  while (i < n) {
    const ch = cleaned[i];
    if (ch === '"') {
      const start = i++;
      while (i < n) {
        if (cleaned[i] === '\\') {
          i += 2;
          continue;
        }
        if (cleaned[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      out += cleaned.slice(start, i);
      prev = '"';
      continue;
    }
    // Single-quoted string in JSON position (key or value)
    if (ch === "'" && (prev === '{' || prev === ',' || prev === ':' || prev === '[')) {
      let j = i + 1;
      let content = '';
      while (j < n) {
        if (cleaned[j] === '\\' && j + 1 < n) {
          const nextCh = cleaned[j + 1];
          content += nextCh === "'" ? "'" : '\\' + nextCh;
          j += 2;
          continue;
        }
        if (cleaned[j] === "'") {
          j++;
          break;
        }
        content += cleaned[j++];
      }
      out += JSON.stringify(content);
      i = j;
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
      while (j < n && /\s/.test(cleaned[j])) j++;
      if (j < n && (cleaned[j] === ']' || cleaned[j] === '}')) {
        i++;
        continue;
      }
      out += ch;
      i++;
      prev = ',';
      continue;
    }
    // Unquoted object key: `{ kind: ... }` or `, xMin: ...`
    if ((prev === '{' || prev === ',') && /[A-Za-z_$]/.test(ch)) {
      const keyMatch = /^([A-Za-z_$][A-Za-z0-9_$-]*)\s*:/.exec(cleaned.slice(i));
      if (keyMatch) {
        out += JSON.stringify(keyMatch[1]);
        i += keyMatch[1].length;
        prev = '"';
        continue;
      }
    }
    if (prev === ':' || prev === ',' || prev === '[') {
      const rest = cleaned.slice(i);
      const literal = /^(?:true|false|null)(?=[\s,\]}]|$)/.exec(rest);
      if (literal) {
        out += literal[0];
        i += literal[0].length;
        prev = 'value';
        continue;
      }
      const nonFinite = /^(?:NaN|-?Infinity)(?=[\s,\]}]|$)/.exec(rest);
      if (nonFinite) {
        out += 'null';
        i += nonFinite[0].length;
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
        const c = cleaned[j];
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
            while (k < n && /\s/.test(cleaned[k]) && cleaned[k] !== '\n' && cleaned[k] !== '\r') k++;
            if (k >= n || cleaned[k] === ',' || cleaned[k] === ']' || cleaned[k] === '}' || cleaned[k] === '\n' || cleaned[k] === '\r') {
              j = k;
              break;
            }
            j = k;
            continue;
          }
        }
        j++;
      }
      const token = cleaned.slice(i, j).trim();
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
  const trimmed = raw.trim().replace(/^```(?:json|lo-diagram|lo-scene3d)?\s*/i, '').replace(/\s*```$/i, '');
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
