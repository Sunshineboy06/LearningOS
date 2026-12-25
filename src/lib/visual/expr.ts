/**
 * Safe, zero-dependency arithmetic expression compiler shared by 2D diagrams and 3D scenes.
 * Never uses eval/Function or property access; rejects scripts, unknown identifiers and control chars.
 * Tolerates natural math notation emitted by LLMs:
 * - Implicit multiplication: `2x`, `3pi`, `2(x+1)`, `(x+1)(x-1)`, `2sin(x)`, `x(x+1)` (for known vars/constants)
 * - Trig/function power shorthand: `sin^2(x)` -> `(sin(x))^2`, `cos^3(2x)` -> `(cos(2*x))^3`
 * - Common LaTeX commands: `\frac{a}{b}`, `\sqrt{x}`, `\sqrt[n]{x}`, `\sin`, `\cos`, `\pi`, `\cdot`, `\times`, `\left(`, `\right)`
 * - Greek symbols mapped to ASCII identifiers when present in allowedVars (e.g. `θ` / `\theta` -> `theta`)
 */

export type ExprFn = (scope: Record<string, number>) => number;

const MAX_EXPR_LENGTH = 240;
const MAX_EXPR_DEPTH = 28;
const MAX_EXPR_TOKENS = 240;

export const EXPR_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E
};

export const EXPR_FUNCTIONS: Record<string, { arity: number | 'variadic'; fn: (args: number[]) => number }> = {
  sqrt: { arity: 1, fn: ([x]) => Math.sqrt(x) },
  cbrt: { arity: 1, fn: ([x]) => Math.cbrt(x) },
  abs: { arity: 1, fn: ([x]) => Math.abs(x) },
  sin: { arity: 1, fn: ([x]) => Math.sin(x) },
  cos: { arity: 1, fn: ([x]) => Math.cos(x) },
  tan: { arity: 1, fn: ([x]) => Math.tan(x) },
  sec: { arity: 1, fn: ([x]) => 1 / Math.cos(x) },
  csc: { arity: 1, fn: ([x]) => 1 / Math.sin(x) },
  cot: { arity: 1, fn: ([x]) => 1 / Math.tan(x) },
  asin: { arity: 1, fn: ([x]) => Math.asin(x) },
  acos: { arity: 1, fn: ([x]) => Math.acos(x) },
  atan: { arity: 1, fn: ([x]) => Math.atan(x) },
  atan2: { arity: 2, fn: ([y, x]) => Math.atan2(y, x) },
  arcsin: { arity: 1, fn: ([x]) => Math.asin(x) },
  arccos: { arity: 1, fn: ([x]) => Math.acos(x) },
  arctan: { arity: 1, fn: ([x]) => Math.atan(x) },
  sinh: { arity: 1, fn: ([x]) => Math.sinh(x) },
  cosh: { arity: 1, fn: ([x]) => Math.cosh(x) },
  tanh: { arity: 1, fn: ([x]) => Math.tanh(x) },
  sind: { arity: 1, fn: ([x]) => Math.sin((x * Math.PI) / 180) },
  cosd: { arity: 1, fn: ([x]) => Math.cos((x * Math.PI) / 180) },
  tand: { arity: 1, fn: ([x]) => Math.tan((x * Math.PI) / 180) },
  deg: { arity: 1, fn: ([x]) => (x * 180) / Math.PI },
  rad: { arity: 1, fn: ([x]) => (x * Math.PI) / 180 },
  floor: { arity: 1, fn: ([x]) => Math.floor(x) },
  ceil: { arity: 1, fn: ([x]) => Math.ceil(x) },
  round: { arity: 1, fn: ([x]) => Math.round(x) },
  ln: { arity: 1, fn: ([x]) => Math.log(x) },
  log: { arity: 1, fn: ([x]) => Math.log10(x) },
  log10: { arity: 1, fn: ([x]) => Math.log10(x) },
  log2: { arity: 1, fn: ([x]) => Math.log2(x) },
  exp: { arity: 1, fn: ([x]) => Math.exp(x) },
  sign: { arity: 1, fn: ([x]) => Math.sign(x) },
  pow: { arity: 2, fn: ([x, y]) => Math.pow(x, y) },
  mod: { arity: 2, fn: ([x, y]) => (y === 0 ? NaN : x % y) },
  hypot: { arity: 'variadic', fn: (args) => Math.hypot(...args) },
  min: { arity: 'variadic', fn: (args) => Math.min(...args) },
  max: { arity: 'variadic', fn: (args) => Math.max(...args) },
  clamp: { arity: 3, fn: ([x, lo, hi]) => Math.min(hi, Math.max(lo, x)) },
  step: { arity: 1, fn: ([x]) => (x >= 0 ? 1 : 0) },
  heaviside: { arity: 1, fn: ([x]) => (x >= 0 ? 1 : 0) }
};

const GREEK_UNICODE: Record<string, string> = {
  'π': 'pi',
  'τ': 'tau',
  'θ': 'theta',
  'α': 'alpha',
  'β': 'beta',
  'γ': 'gamma',
  'δ': 'delta',
  'ε': 'eps',
  'λ': 'lambda',
  'μ': 'mu',
  'ρ': 'rho',
  'σ': 'sigma',
  'φ': 'phi',
  'ω': 'omega'
};

interface ExprToken {
  type: 'num' | 'id' | 'op' | 'eof';
  value: string;
}

/** Extracts a balanced `{...}` group starting at `start` (which must be `{`). */
function readBraceGroup(text: string, start: number): { content: string; next: number } | null {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return { content: text.slice(start + 1, i), next: i + 1 };
    }
  }
  return null;
}

/** Rewrites `\frac{a}{b}` and `\sqrt[n]{x}` / `\sqrt{x}` safely without regex backtracking. */
function rewriteLatexMacros(input: string): string {
  let text = input;
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    // \frac{num}{den} or \dfrac / \tfrac
    const fracMatch = /\\(?:d|t)?frac\b/.exec(text);
    if (fracMatch) {
      let i = fracMatch.index + fracMatch[0].length;
      while (i < text.length && /\s/.test(text[i])) i++;
      const num = readBraceGroup(text, i);
      if (num) {
        let j = num.next;
        while (j < text.length && /\s/.test(text[j])) j++;
        const den = readBraceGroup(text, j);
        if (den) {
          text = text.slice(0, fracMatch.index) + `((${num.content})/(${den.content}))` + text.slice(den.next);
          changed = true;
          continue;
        }
      }
    }
    // \sqrt[n]{x} or \sqrt{x}
    const sqrtMatch = /\\sqrt\b/.exec(text);
    if (sqrtMatch) {
      let i = sqrtMatch.index + sqrtMatch[0].length;
      while (i < text.length && /\s/.test(text[i])) i++;
      let rootIndex: string | undefined;
      if (text[i] === '[') {
        const closeBracket = text.indexOf(']', i + 1);
        if (closeBracket > i + 1) {
          rootIndex = text.slice(i + 1, closeBracket).trim();
          i = closeBracket + 1;
          while (i < text.length && /\s/.test(text[i])) i++;
        }
      }
      const arg = readBraceGroup(text, i);
      if (arg) {
        const replacement = rootIndex ? `pow((${arg.content}),(1/(${rootIndex})))` : `sqrt(${arg.content})`;
        text = text.slice(0, sqrtMatch.index) + replacement + text.slice(arg.next);
        changed = true;
        continue;
      }
    }
    if (!changed) break;
  }
  return text;
}

/** Rewrites `sin^2(x)` / `cos^3(2*x)` into `(sin(x))^2`. */
function rewriteTrigPowers(input: string): string {
  const re = /\b(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|sind|cosd|tand)\s*\^\s*(\d+|\([^()]{1,24}\))\s*\(/g;
  let text = input;
  for (let pass = 0; pass < 6; pass++) {
    re.lastIndex = 0;
    const match = re.exec(text);
    if (!match) break;
    const fnName = match[1];
    const exponent = match[2];
    const openParen = match.index + match[0].length - 1;
    let depth = 0;
    let closeParen = -1;
    for (let i = openParen; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') {
        depth--;
        if (depth === 0) {
          closeParen = i;
          break;
        }
      }
    }
    if (closeParen < 0) break;
    const inner = text.slice(openParen + 1, closeParen);
    text = text.slice(0, match.index) + `(${fnName}(${inner}))^${exponent}` + text.slice(closeParen + 1);
  }
  return text;
}

/** Rewrites unambiguous `|expr|` pairs into `abs(expr)`. */
function rewriteAbsBars(input: string): string {
  if (!input.includes('|')) return input;
  let text = input;
  for (let pass = 0; pass < 6; pass++) {
    const next = text.replace(/\|([^|]+)\|/g, 'abs($1)');
    if (next === text) break;
    text = next;
  }
  return text;
}

/** Normalizes natural math/LaTeX notation into clean arithmetic syntax before tokenizing. */
export function normalizeMathExpression(source: string): string {
  let expr = String(source ?? '').trim();
  if (!expr) return '';
  // Strip outer $...$ if the model accidentally wrapped an expression in inline LaTeX delimiters.
  if (expr.length >= 2 && expr.startsWith('$') && expr.endsWith('$')) {
    expr = expr.slice(1, -1).trim();
  }
  // Reject template literals and JS-looking syntax early before brace rewriting.
  if (/[`"';]/.test(expr) || expr.includes('${')) return expr;

  expr = rewriteLatexMacros(expr);
  // Normalize LaTeX spacing, delimiters, operators and known math functions/constants.
  expr = expr
    .replace(/\\(?:left|right)\s*([()[\]|])/g, '$1')
    .replace(/\\(?:cdot|times)\b/g, '*')
    .replace(/\\div\b/g, '/')
    .replace(/\\(sin|cos|tan|sec|csc|cot|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|sqrt|abs|min|max|floor|ceil|round|pi|tau|theta|alpha|beta|gamma|delta|lambda|mu|rho|sigma|phi|omega)\b/g, '$1')
    .replace(/[×·∗]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/\*\*/g, '^')
    .replace(/\^\{([^{}]+)\}/g, '^($1)')
    .replace(/\{([^{}]+)\}/g, '($1)');

  // Replace Unicode Greek letters with ASCII names.
  for (const [sym, name] of Object.entries(GREEK_UNICODE)) {
    if (expr.includes(sym)) expr = expr.split(sym).join(name);
  }

  // Convert superscript digits like x² or x³ when adjacent to identifiers or `)`.
  expr = expr
    .replace(/²/g, '^2')
    .replace(/³/g, '^3');

  expr = rewriteAbsBars(expr);
  expr = rewriteTrigPowers(expr);
  return expr.trim();
}

function tokenizeExpression(source: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  const push = (type: ExprToken['type'], value: string) => {
    tokens.push({ type, value });
    if (tokens.length > MAX_EXPR_TOKENS) throw new Error('表达式过长');
  };
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
    if (number) {
      push('num', number[0]);
      i += number[0].length;
      continue;
    }
    const ident = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
    if (ident) {
      push('id', ident[0]);
      i += ident[0].length;
      continue;
    }
    if ('+-*/^(),'.includes(ch)) {
      push('op', ch);
      i++;
      continue;
    }
    throw new Error('表达式包含不允许的字符');
  }
  push('eof', '');
  return tokens;
}

/**
 * Inserts explicit `*` tokens for unambiguous implicit multiplication (e.g. `2x`, `3pi`, `2(x+1)`,
 * `(x+1)(x-1)`, `2sin(x)`). Never turns an unknown identifier call like `alert(1)` into multiplication.
 */
function insertImplicitMultiplication(tokens: ExprToken[], allowedVars: Set<string>): ExprToken[] {
  const out: ExprToken[] = [];
  const isKnownValueIdent = (name: string) =>
    Object.hasOwn(EXPR_CONSTANTS, name) || allowedVars.has(name);
  const isKnownFunction = (name: string) => Object.hasOwn(EXPR_FUNCTIONS, name);

  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    out.push(cur);
    if (cur.type === 'eof') break;
    const next = tokens[i + 1];
    if (!next || next.type === 'eof') continue;

    const needMul =
      // `2x`, `2pi`, `2sin(x)`, `2(x+1)`
      (cur.type === 'num' && (next.type === 'id' || (next.type === 'op' && next.value === '('))) ||
      // `(x+1)(x-1)`, `(x+1)2`, `(x+1)x`, `(x+1)sin(x)`
      (cur.type === 'op' && cur.value === ')' && (next.type === 'num' || next.type === 'id' || (next.type === 'op' && next.value === '('))) ||
      // `x(x+1)` or `pi(x+1)` ONLY when `cur` is a known variable/constant (not a function and not an unknown call like `alert(1)`)
      (cur.type === 'id' && !isKnownFunction(cur.value) && isKnownValueIdent(cur.value) && next.type === 'op' && next.value === '(') ||
      // `x y` or `a x` when separated by space and both are known identifiers or next is a known function/constant
      (cur.type === 'id' && !isKnownFunction(cur.value) && isKnownValueIdent(cur.value) && (next.type === 'num' || next.type === 'id'));

    if (needMul) {
      out.push({ type: 'op', value: '*' });
      if (out.length > MAX_EXPR_TOKENS * 2) throw new Error('表达式过长');
    }
  }
  return out;
}

const EXPRESSION_COMPILE_CACHE_LIMIT = 4000;
const expressionCompileCache = new Map<string, ExprFn>();

export function compileMathExpression(source: string, allowedVars: Iterable<string> = []): ExprFn {
  const rawSource = String(source ?? '');
  const vars = Array.from(new Set(allowedVars)).sort();
  const cacheKey = vars.join('\u0001') + '\u0000' + rawSource;
  const cached = expressionCompileCache.get(cacheKey);
  if (cached) return cached;
  const compiled = compileMathExpressionUncached(rawSource, vars);
  if (expressionCompileCache.size >= EXPRESSION_COMPILE_CACHE_LIMIT) {
    const oldest = expressionCompileCache.keys().next().value;
    if (oldest !== undefined) expressionCompileCache.delete(oldest);
  }
  expressionCompileCache.set(cacheKey, compiled);
  return compiled;
}

function compileMathExpressionUncached(source: string, allowedVars: Iterable<string>): ExprFn {
  const expr = normalizeMathExpression(source);
  if (!expr) throw new Error('表达式为空');
  if (expr.length > MAX_EXPR_LENGTH) throw new Error('表达式过长');
  const vars = new Set(allowedVars);
  const rawTokens = tokenizeExpression(expr);
  const tokens = insertImplicitMultiplication(rawTokens, vars);
  let pos = 0;
  let depth = 0;
  let steps = 0;

  const peek = () => tokens[pos];
  const tick = () => {
    if (++steps > MAX_EXPR_TOKENS * 5) throw new Error('表达式过于复杂');
  };
  const expectOp = (value: string) => {
    const token = tokens[pos];
    if (!token || token.type !== 'op' || token.value !== value) throw new Error(`缺少 ${value}`);
    pos++;
  };
  const enter = () => {
    if (++depth > MAX_EXPR_DEPTH) throw new Error('表达式嵌套过深');
  };
  const leave = () => {
    depth--;
  };

  const parsePrimary = (): ExprFn => {
    tick();
    const token = peek();
    if (!token) throw new Error('表达式不完整');
    if (token.type === 'num') {
      pos++;
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new Error('数值无效');
      return () => value;
    }
    if (token.type === 'op' && token.value === '(') {
      pos++;
      enter();
      const inner = parseAdditive();
      leave();
      expectOp(')');
      return inner;
    }
    if (token.type === 'id') {
      pos++;
      const name = token.value;
      if (peek()?.type === 'op' && peek().value === '(') {
        pos++;
        const spec = EXPR_FUNCTIONS[name];
        if (!spec) throw new Error(`不支持的函数 ${name}`);
        const args: ExprFn[] = [];
        if (!(peek()?.type === 'op' && peek().value === ')')) {
          for (;;) {
            args.push(parseAdditive());
            if (peek()?.type === 'op' && peek().value === ',') {
              pos++;
              continue;
            }
            break;
          }
        }
        expectOp(')');
        if (spec.arity !== 'variadic' && args.length !== spec.arity) throw new Error(`函数 ${name} 参数个数不对`);
        if (spec.arity === 'variadic' && args.length === 0) throw new Error(`函数 ${name} 缺少参数`);
        return (scope) => {
          const values = args.map((arg) => arg(scope));
          if (values.some((value) => !Number.isFinite(value))) return NaN;
          return spec.fn(values);
        };
      }
      if (Object.hasOwn(EXPR_CONSTANTS, name)) {
        const value = EXPR_CONSTANTS[name];
        return () => value;
      }
      if (!vars.has(name)) throw new Error(`未知变量 ${name}`);
      return (scope) => {
        const value = scope[name];
        return typeof value === 'number' ? value : NaN;
      };
    }
    throw new Error('表达式不完整');
  };

  const parsePower = (): ExprFn => {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().value === '^') {
      pos++;
      enter();
      const exponent = parseUnary();
      leave();
      return (scope) => {
        const a = base(scope);
        const b = exponent(scope);
        return Number.isFinite(a) && Number.isFinite(b) ? Math.pow(a, b) : NaN;
      };
    }
    return base;
  };

  const parseUnary = (): ExprFn => {
    const token = peek();
    if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
      pos++;
      enter();
      const operand = parseUnary();
      leave();
      return token.value === '-' ? (scope) => -operand(scope) : operand;
    }
    return parsePower();
  };

  const parseMultiplicative = (): ExprFn => {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      tick();
      const op = tokens[pos++].value;
      const right = parseUnary();
      const prev = left;
      left = op === '*'
        ? (scope) => prev(scope) * right(scope)
        : (scope) => prev(scope) / right(scope);
    }
    return left;
  };

  function parseAdditive(): ExprFn {
    let left = parseMultiplicative();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      tick();
      const op = tokens[pos++].value;
      const right = parseMultiplicative();
      const prev = left;
      left = op === '+'
        ? (scope) => prev(scope) + right(scope)
        : (scope) => prev(scope) - right(scope);
    }
    return left;
  }

  const fn = parseAdditive();
  if (peek().type !== 'eof') throw new Error('表达式有多余内容');
  return fn;
}

export function evaluateMathExpression(source: string, scope: Record<string, number> = {}): number {
  const fn = compileMathExpression(source, Object.keys(scope));
  const value = fn(scope);
  return Number.isFinite(value) ? value : NaN;
}
