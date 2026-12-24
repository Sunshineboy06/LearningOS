import type { Block, BlockType } from './types';

// ---------- MathML AST Types ----------

export type MathVariant =
  | 'normal'
  | 'bold'
  | 'italic'
  | 'bold-italic'
  | 'double-struck'
  | 'script'
  | 'fraktur';

export type MathNode =
  | { kind: 'mi'; text: string; variant?: MathVariant }
  | { kind: 'mn'; text: string }
  | { kind: 'mo'; text: string; stretchy?: boolean; fence?: boolean; largeop?: boolean }
  | { kind: 'mtext'; text: string }
  | { kind: 'mspace'; width: string }
  | { kind: 'mrow'; children: MathNode[] }
  | { kind: 'mfrac'; numerator: MathNode[]; denominator: MathNode[] }
  | { kind: 'msqrt'; content: MathNode[] }
  | { kind: 'mroot'; content: MathNode[]; index: MathNode[] }
  | { kind: 'msup'; base: MathNode[]; sup: MathNode[] }
  | { kind: 'msub'; base: MathNode[]; sub: MathNode[] }
  | { kind: 'msubsup'; base: MathNode[]; sub: MathNode[]; sup: MathNode[] }
  | { kind: 'mover'; base: MathNode[]; over: MathNode[]; accent?: boolean }
  | { kind: 'munder'; base: MathNode[]; under: MathNode[]; accentunder?: boolean }
  | { kind: 'munderover'; base: MathNode[]; under: MathNode[]; over: MathNode[] }
  | { kind: 'mtable'; rows: MathNode[][][]; open?: string; close?: string };

// ---------- Markdown AST Types ----------

export type TableAlign = 'left' | 'center' | 'right' | null;

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'del'; children: MdInline[] }
  | { type: 'code'; code: string }
  | { type: 'link'; href: string; title?: string; children: MdInline[] }
  | { type: 'math'; raw: string; nodes: MathNode[] }
  | { type: 'break' };

export interface MdListItem {
  children: MdInline[];
  blocks?: MdBlock[];
  checked?: boolean;
}

export type MdAlert = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MdInline[] }
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'blockquote'; blocks: MdBlock[]; alert?: MdAlert }
  | { type: 'list'; ordered: boolean; start?: number; items: MdListItem[] }
  | { type: 'code'; lang: string; code: string; unclosed?: boolean }
  | { type: 'table'; alignments: TableAlign[]; headers: MdInline[][]; rows: MdInline[][][] }
  | { type: 'hr' }
  | { type: 'math'; raw: string; nodes: MathNode[] };

// ---------- URL Sanitizer ----------

/**
 * Validates and sanitizes link URLs.
 * Only permits explicit `http://`, `https://`, and `mailto:` schemes.
 * Rejects `javascript:`, `data:`, `vbscript:`, control-char obfuscation, and malformed URLs.
 */
export function sanitizeUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  // Reject ASCII control chars (e.g. java\tscript:, java\nscript:)
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;

  if (!/^(?:https?:\/\/|mailto:)/i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'http:' || proto === 'https:') {
      if (!parsed.hostname) return null;
      return trimmed;
    }
    if (proto === 'mailto:') {
      return trimmed.length > 'mailto:'.length ? trimmed : null;
    }
    return null;
  } catch {
    return null;
  }
}

// ---------- LaTeX -> Safe MathML AST Parser ----------

const GREEK_LOWER: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ϵ',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  varkappa: 'ϰ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  omicron: 'ο',
  pi: 'π',
  varpi: 'ϖ',
  rho: 'ρ',
  varrho: 'ϱ',
  sigma: 'σ',
  varsigma: 'ς',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'ϕ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  digamma: 'ϝ'
};

const GREEK_UPPER: Record<string, string> = {
  Alpha: 'Α',
  Beta: 'Β',
  Gamma: 'Γ',
  Delta: 'Δ',
  Epsilon: 'Ε',
  Zeta: 'Ζ',
  Eta: 'Η',
  Theta: 'Θ',
  Iota: 'Ι',
  Kappa: 'Κ',
  Lambda: 'Λ',
  Mu: 'Μ',
  Nu: 'Ν',
  Xi: 'Ξ',
  Omicron: 'Ο',
  Pi: 'Π',
  Rho: 'Ρ',
  Sigma: 'Σ',
  Tau: 'Τ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Chi: 'Χ',
  Psi: 'Ψ',
  Omega: 'Ω',
  Digamma: 'Ϝ'
};

const MATH_OPERATORS: Record<string, string> = {
  pm: '±',
  mp: '∓',
  times: '×',
  div: '÷',
  cdot: '·',
  cdots: '⋯',
  ldots: '…',
  dots: '…',
  vdots: '⋮',
  ddots: '⋱',
  ast: '∗',
  star: '⋆',
  circ: '∘',
  bullet: '•',
  oplus: '⊕',
  otimes: '⊗',
  odot: '⊙',
  dagger: '†',
  ddagger: '‡',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  simeq: '≃',
  cong: '≅',
  propto: '∝',
  ll: '≪',
  gg: '≫',
  prec: '≺',
  succ: '≻',
  preceq: '⪯',
  succeq: '⪰',
  mid: '∣',
  parallel: '∥',
  perp: '⊥',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  gets: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  implies: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  iff: '⇔',
  mapsto: '↦',
  uparrow: '↑',
  downarrow: '↓',
  Uparrow: '⇑',
  Downarrow: '⇓',
  nearrow: '↗',
  searrow: '↘',
  in: '∈',
  notin: '∉',
  ni: '∋',
  subset: '⊂',
  supset: '⊃',
  subseteq: '⊆',
  supseteq: '⊇',
  nsubseteq: '⊈',
  cup: '∪',
  cap: '∩',
  setminus: '∖',
  forall: '∀',
  exists: '∃',
  nexists: '∄',
  neg: '¬',
  lnot: '¬',
  land: '∧',
  wedge: '∧',
  lor: '∨',
  vee: '∨',
  top: '⊤',
  bot: '⊥',
  vdash: '⊢',
  models: '⊨',
  therefore: '∴',
  because: '∵',
  angle: '∠',
  triangle: '△',
  square: '□',
  prime: '′',
  degree: '°',
  langle: '⟨',
  rangle: '⟩',
  lfloor: '⌊',
  rfloor: '⌋',
  lceil: '⌈',
  rceil: '⌉',
  vert: '|',
  Vert: '‖',
  lvert: '|',
  rvert: '|',
  lVert: '‖',
  rVert: '‖',
  lbrace: '{',
  rbrace: '}',
  lbrack: '[',
  rbrack: ']',
  llbracket: '⟦',
  rrbracket: '⟧',
  mvert: '|',
  Mvert: '‖',
  lgroup: '(',
  rgroup: ')',
  lmoustache: '⎰',
  rmoustache: '⎱',
  ulcorner: '⌜',
  urcorner: '⌝',
  llcorner: '⌞',
  lrcorner: '⌟',
  leqslant: '≤',
  geqslant: '≥',
  lesssim: '≲',
  gtrsim: '≳',
  lessapprox: '⪅',
  gtrapprox: '⪆',
  nless: '⊀',
  ngtr: '⊁',
  nleq: '≰',
  ngeq: '≱',
  nleqslant: '≰',
  ngeqslant: '≱',
  precsim: '≾',
  succsim: '≿',
  precapprox: '⪷',
  succapprox: '⪸',
  subsetneq: '⊊',
  supsetneq: '⊋',
  subseteqq: '⫅',
  supseteqq: '⫆',
  nsubseteqq: '⊈',
  nsupseteqq: '⊉',
  sqsubset: '⊏',
  sqsupset: '⊐',
  sqsubseteq: '⊑',
  sqsupseteq: '⊒',
  triangleq: '≜',
  doteq: '≐',
  doteqdot: '≑',
  coloneqq: '≔',
  eqqcolon: '≕',
  approxeq: '≊',
  asymp: '≍',
  bowtie: '⋈',
  Join: '⋈',
  ltimes: '⋉',
  rtimes: '⋊',
  wr: '≀',
  amalg: '⨿',
  sqcup: '⊔',
  sqcap: '⊓',
  uplus: '⊎',
  complement: '∁',
  smallsetminus: '∖',
  dashv: '⊣',
  vDash: '⊨',
  Vdash: '⊩',
  nvdash: '⊬',
  nvDash: '⊭',
  nVdash: '⊮',
  nVDash: '⊯',
  nparallel: '∦',
  nmid: '∤',
  shortmid: '∣',
  shortparallel: '∥',
  nshortmid: '∤',
  longrightarrow: '⟶',
  longleftarrow: '⟵',
  longleftrightarrow: '⟷',
  Longrightarrow: '⟹',
  Longleftarrow: '⟸',
  Longleftrightarrow: '⟺',
  longmapsto: '⟼',
  hookrightarrow: '↪',
  hookleftarrow: '↩',
  twoheadrightarrow: '↠',
  twoheadleftarrow: '↞',
  leftharpoonup: '↼',
  leftharpoondown: '↽',
  rightharpoonup: '⇀',
  rightharpoondown: '⇁',
  rightleftharpoons: '⇌',
  leftrightharpoons: '⇋',
  updownarrow: '↕',
  Updownarrow: '⇕',
  nwarrow: '↖',
  swarrow: '↙',
  leadsto: '⇝',
  rightsquigarrow: '⇝',
  leftrightsquigarrow: '↭',
  rightarrowtail: '↣',
  leftarrowtail: '↢',
  triangledown: '▽',
  bigtriangleup: '△',
  bigtriangledown: '▽',
  lozenge: '◊',
  blacktriangle: '▲',
  blacktriangledown: '▼',
  blacktriangleleft: '◀',
  blacktriangleright: '▶',
  blacklozenge: '◆',
  blacksquare: '■',
  Box: '□',
  diamond: '⋄',
  Diamond: '◇',
  clubsuit: '♣',
  diamondsuit: '♢',
  heartsuit: '♡',
  spadesuit: '♠',
  flat: '♭',
  natural: '♮',
  sharp: '♯',
  checkmark: '✓',
  maltese: '✠',
  colon: ':',
  ominus: '⊖',
  oslash: '⊘',
  bigcirc: '◯',
  triangleright: '▷',
  triangleleft: '◁',
  vartriangle: '△',
  backprime: '‵',
  measuredangle: '∡',
  sphericalangle: '∢',
  nrightarrow: '↛',
  nleftarrow: '↚',
  nleftrightarrow: '↮',
  nRightarrow: '⇏',
  nLeftarrow: '⇍',
  nLeftrightarrow: '⇎',
  notni: '∌',
  owns: '∋'
};

const MATH_IDENT_SYMBOLS: Record<string, string> = {
  hbar: 'ℏ',
  ell: 'ℓ',
  Re: 'ℜ',
  Im: 'ℑ',
  wp: '℘',
  aleph: 'ℵ',
  emptyset: '∅',
  varnothing: '∅',
  imath: 'ı',
  jmath: 'ȷ',
  beth: 'ℶ',
  gimel: 'ℷ',
  daleth: 'ℸ',
  mho: '℧',
  Finv: 'Ⅎ',
  Game: '⅁',
  Bbbk: '𝕜'
};

const BIG_OPERATORS: Record<string, { symbol: string; underOver: boolean }> = {
  sum: { symbol: '∑', underOver: true },
  prod: { symbol: '∏', underOver: true },
  coprod: { symbol: '∐', underOver: true },
  bigcup: { symbol: '⋃', underOver: true },
  bigcap: { symbol: '⋂', underOver: true },
  bigoplus: { symbol: '⨁', underOver: true },
  bigotimes: { symbol: '⨂', underOver: true },
  bigvee: { symbol: '⋁', underOver: true },
  bigwedge: { symbol: '⋀', underOver: true },
  int: { symbol: '∫', underOver: false },
  iint: { symbol: '∬', underOver: false },
  iiint: { symbol: '∭', underOver: false },
  oint: { symbol: '∮', underOver: false }
};

const NAMED_FUNCTIONS = new Set([
  'lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'arg', 'det',
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'log', 'ln', 'lg', 'exp', 'dim', 'ker', 'hom', 'deg', 'gcd', 'Pr', 'mod', 'bmod'
]);

const UNDER_OVER_FUNCTIONS = new Set(['lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'Pr']);

const ACCENT_MAP: Record<string, { symbol: string; position: 'over' | 'under'; accent: boolean }> = {
  hat: { symbol: '^', position: 'over', accent: true },
  widehat: { symbol: '^', position: 'over', accent: true },
  bar: { symbol: '¯', position: 'over', accent: true },
  overline: { symbol: '¯', position: 'over', accent: true },
  underline: { symbol: '_', position: 'under', accent: true },
  vec: { symbol: '→', position: 'over', accent: true },
  tilde: { symbol: '~', position: 'over', accent: true },
  widetilde: { symbol: '~', position: 'over', accent: true },
  dot: { symbol: '˙', position: 'over', accent: true },
  ddot: { symbol: '¨', position: 'over', accent: true },
  acute: { symbol: '´', position: 'over', accent: true },
  grave: { symbol: '`', position: 'over', accent: true },
  check: { symbol: 'ˇ', position: 'over', accent: true },
  breve: { symbol: '˘', position: 'over', accent: true },
  overbrace: { symbol: '⏞', position: 'over', accent: false },
  underbrace: { symbol: '⏟', position: 'under', accent: false },
  overrightarrow: { symbol: '→', position: 'over', accent: true },
  overleftarrow: { symbol: '←', position: 'over', accent: true },
  overleftrightarrow: { symbol: '↔', position: 'over', accent: true },
  underrightarrow: { symbol: '→', position: 'under', accent: true },
  underleftarrow: { symbol: '←', position: 'under', accent: true },
  widecheck: { symbol: 'ˇ', position: 'over', accent: true },
  overparen: { symbol: '⏜', position: 'over', accent: false },
  underparen: { symbol: '⏝', position: 'under', accent: false },
  mathring: { symbol: '˚', position: 'over', accent: true }
};

const FONT_VARIANTS: Record<string, MathVariant> = {
  mathbf: 'bold',
  boldsymbol: 'bold',
  bm: 'bold',
  mathrm: 'normal',
  mathit: 'italic',
  mathbb: 'double-struck',
  mathbbm: 'double-struck',
  mathds: 'double-struck',
  mathcal: 'script',
  mathscr: 'script',
  mathfrak: 'fraktur',
  mathsf: 'normal',
  mathtt: 'normal'
};

const TEXT_COMMANDS = new Set(['text', 'textrm', 'textbf', 'textit', 'texttt', 'textsf', 'textnormal', 'textup', 'textmd', 'textsl', 'mbox', 'hbox', 'emph', 'ce']);

const MATH_WRAPPER_COMMANDS = new Set([
  'boxed', 'fbox', 'framebox', 'cancel', 'bcancel', 'xcancel', 'ensuremath', 'smash',
  'mathclap', 'mathllap', 'mathrlap', 'mathop', 'mathrel', 'mathbin', 'mathord',
  'mathopen', 'mathclose', 'mathpunct', 'mathinner', 'mathchoice'
]);

const SPACE_COMMANDS: Record<string, string> = {
  ',': '0.167em',
  ':': '0.222em',
  '>': '0.222em',
  ';': '0.278em',
  ' ': '0.25em',
  '!': '-0.167em',
  quad: '1em',
  qquad: '2em',
  enspace: '0.5em',
  thinspace: '0.167em'
};

const SIZE_COMMANDS = new Set([
  'big', 'Big', 'bigg', 'Bigg',
  'bigl', 'Bigl', 'biggl', 'Biggl',
  'bigr', 'Bigr', 'biggr', 'Biggr',
  'bigm', 'Bigm', 'biggm', 'Biggm',
  'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle'
]);

const IGNORED_COMMANDS = new Set([
  'limits', 'nolimits', 'nonumber', 'notag', 'allowbreak', 'nobreak', 'ignorespaces',
  'hline', 'hdashline', 'strut', 'rm', 'bf', 'it', 'sf', 'tt', 'cal', 'mit'
]);

const X_ARROWS: Record<string, string> = {
  xrightarrow: '→',
  xleftarrow: '←',
  xleftrightarrow: '↔',
  xRightarrow: '⇒',
  xLeftarrow: '⇐',
  xLeftrightarrow: '⇔',
  xmapsto: '↦',
  xhookrightarrow: '↪',
  xhookleftarrow: '↩',
  xlongrightarrow: '⟶',
  xlongleftarrow: '⟵',
  xLongrightarrow: '⟹',
  xLongleftarrow: '⟸',
  xrightleftharpoons: '⇌',
  xleftrightharpoons: '⇋'
};

const NEGATED_SYMBOLS: Record<string, string> = {
  '=': '≠', '∈': '∉', '∋': '∌', '⊂': '⊄', '⊃': '⊅', '⊆': '⊈', '⊇': '⊉',
  '≡': '≢', '∼': '≁', '≃': '≄', '≈': '≉', '<': '≮', '>': '≯', '≤': '≰', '≥': '≱',
  '∣': '∤', '∥': '∦', '∃': '∄', '|': '∤', '→': '↛', '⇒': '⇏', '↔': '↮', '⇔': '⇎'
};

const TEXT_LOGOS: Record<string, string> = {
  TeX: 'TeX', LaTeX: 'LaTeX', XeTeX: 'XeTeX', XeLaTeX: 'XeLaTeX', AmS: 'AmS'
};

const ENV_DELIMITERS: Record<string, { open?: string; close?: string }> = {
  pmatrix: { open: '(', close: ')' },
  bmatrix: { open: '[', close: ']' },
  Bmatrix: { open: '{', close: '}' },
  vmatrix: { open: '|', close: '|' },
  Vmatrix: { open: '‖', close: '‖' },
  matrix: {},
  smallmatrix: {},
  cases: { open: '{' },
  dcases: { open: '{' },
  aligned: {},
  align: {},
  'align*': {},
  gathered: {},
  gather: {},
  'gather*': {},
  split: {},
  subarray: {},
  rcases: { close: '}' },
  alignedat: {},
  alignat: {},
  'alignat*': {},
  equation: {},
  'equation*': {},
  array: {},
  'array*': {}
};

const MAX_LATEX_DEPTH = 32;
const MAX_LATEX_STEPS = 8000;

function applyVariant(nodes: MathNode[], variant: MathVariant): MathNode[] {
  return nodes.map((node): MathNode => {
    switch (node.kind) {
      case 'mi':
        return { ...node, variant };
      case 'mrow':
        return { ...node, children: applyVariant(node.children, variant) };
      case 'msup':
        return { ...node, base: applyVariant(node.base, variant) };
      case 'msub':
        return { ...node, base: applyVariant(node.base, variant) };
      case 'msubsup':
        return { ...node, base: applyVariant(node.base, variant) };
      default:
        return node;
    }
  });
}

function isUnderOverNode(node: MathNode): boolean {
  if (node.kind === 'mo') {
    if (node.largeop) {
      return (
        node.text === '∑' ||
        node.text === '∏' ||
        node.text === '∐' ||
        node.text === '⋃' ||
        node.text === '⋂' ||
        node.text === '⨁' ||
        node.text === '⨂' ||
        node.text === '⋁' ||
        node.text === '⋀'
      );
    }
    return UNDER_OVER_FUNCTIONS.has(node.text);
  }
  return false;
}

class LatexParser {
  private pos = 0;
  private steps = 0;
  private readonly len: number;

  constructor(private readonly src: string) {
    this.len = src.length;
  }

  private tick(): void {
    if (++this.steps > MAX_LATEX_STEPS) {
      throw new Error('LaTeX expression complexity limit exceeded');
    }
  }

  private skipSpaces(): void {
    while (this.pos < this.len && /\s/.test(this.src[this.pos])) {
      this.pos++;
    }
  }

  private peek(): string {
    return this.pos < this.len ? this.src[this.pos] : '';
  }

  private readCommandName(): string {
    // Assumes current char is '\\'
    this.pos++;
    if (this.pos >= this.len) return '\\';
    const first = this.src[this.pos];
    if (/[A-Za-z]/.test(first)) {
      const start = this.pos;
      while (this.pos < this.len && /[A-Za-z]/.test(this.src[this.pos])) {
        this.pos++;
      }
      return this.src.slice(start, this.pos);
    }
    this.pos++;
    return first;
  }

  private peekCommand(): string | null {
    const saved = this.pos;
    this.skipSpaces();
    if (this.peek() !== '\\') {
      this.pos = saved;
      return null;
    }
    const name = this.readCommandName();
    this.pos = saved;
    return name;
  }

  private readRawBraceText(): string {
    this.skipSpaces();
    if (this.peek() !== '{') {
      if (this.pos < this.len) {
        return this.src[this.pos++];
      }
      return '';
    }
    this.pos++; // consume '{'
    let depth = 1;
    let out = '';
    while (this.pos < this.len && depth > 0) {
      const ch = this.src[this.pos++];
      if (ch === '\\' && this.pos < this.len) {
        const next = this.src[this.pos];
        if (next === '{' || next === '}' || next === '\\' || next === '%' || next === '&' || next === '_' || next === '#' || next === '$') {
          out += next;
          this.pos++;
        } else {
          out += ch;
        }
      } else if (ch === '{') {
        depth++;
        out += ch;
      } else if (ch === '}') {
        depth--;
        if (depth > 0) out += ch;
      } else {
        out += ch;
      }
    }
    return out;
  }

  private readBracketGroup(depth: number): MathNode[] | null {
    const saved = this.pos;
    this.skipSpaces();
    if (this.peek() !== '[') {
      this.pos = saved;
      return null;
    }
    this.pos++; // consume '['
    const nodes = this.parseSequence(depth + 1, { stopAtBracket: true });
    if (this.peek() === ']') this.pos++;
    return nodes;
  }

  private readDelimiter(): string {
    this.skipSpaces();
    if (this.pos >= this.len) return '';
    const ch = this.src[this.pos];
    if (ch === '.') {
      this.pos++;
      return '';
    }
    if (ch === '\\') {
      const cmd = this.readCommandName();
      if (cmd === '{' || cmd === '}' || cmd === '|') {
        return cmd === '|' ? '‖' : cmd;
      }
      if (Object.hasOwn(MATH_OPERATORS, cmd)) {
        return MATH_OPERATORS[cmd];
      }
      return cmd;
    }
    this.pos++;
    return ch;
  }

  private readArg(depth: number): MathNode[] {
    this.skipSpaces();
    if (this.pos >= this.len) return [];
    if (depth > MAX_LATEX_DEPTH) {
      const rest = this.readRawBraceText();
      return rest ? [{ kind: 'mtext', text: rest }] : [];
    }
    if (this.peek() === '{') {
      this.pos++; // '{'
      const inner = this.parseSequence(depth + 1, { stopAtBrace: true });
      if (this.peek() === '}') this.pos++;
      return inner;
    }
    const atom = this.parseAtom(depth + 1, true);
    return atom ? [atom] : [];
  }

  public parseSequence(
    depth: number,
    options: {
      stopAtBrace?: boolean;
      stopAtBracket?: boolean;
      stopAtRight?: boolean;
      stopAtEnvEnd?: string;
      stopAtCellOrRow?: boolean;
    } = {}
  ): MathNode[] {
    if (depth > MAX_LATEX_DEPTH) {
      throw new Error('LaTeX nesting depth exceeded');
    }
    const nodes: MathNode[] = [];

    while (this.pos < this.len) {
      this.tick();
      this.skipSpaces();
      if (this.pos >= this.len) break;

      const ch = this.peek();
      if (options.stopAtBrace && ch === '}') break;
      if (options.stopAtBracket && ch === ']') break;
      if (options.stopAtCellOrRow && ch === '&') break;

      if (ch === '\\') {
        const nextCmd = this.peekCommand();
        if (options.stopAtRight && nextCmd === 'right') break;
        if (options.stopAtCellOrRow && nextCmd === '\\') break;
        if (options.stopAtEnvEnd && nextCmd === 'end') break;
      }

      // Stray closing brace/bracket outside a group -> skip gracefully or emit literal
      if (ch === '}') {
        this.pos++;
        continue;
      }

      const item = this.parseScriptedAtom(depth);
      if (item) nodes.push(item);
    }

    return nodes;
  }

  private parseScriptedAtom(depth: number): MathNode | null {
    const atom = this.parseAtom(depth, false);
    if (!atom) return null;

    let forceUnderOver: boolean | null = null;
    let sub: MathNode[] | null = null;
    let sup: MathNode[] | null = null;

    // Collect primes, \limits / \nolimits, subscripts, and superscripts in any order.
    for (;;) {
      this.tick();
      const saved = this.pos;
      this.skipSpaces();

      if (this.peek() === '\\') {
        const cmd = this.peekCommand();
        if (cmd === 'limits') {
          this.readCommandName();
          forceUnderOver = true;
          continue;
        }
        if (cmd === 'nolimits') {
          this.readCommandName();
          forceUnderOver = false;
          continue;
        }
        this.pos = saved;
        break;
      }

      if (this.peek() === "'") {
        let primes = '';
        while (this.peek() === "'") {
          primes += '′';
          this.pos++;
        }
        const primeNode: MathNode = { kind: 'mo', text: primes };
        sup = sup ? [...sup, primeNode] : [primeNode];
        continue;
      }

      if (this.peek() === '_') {
        this.pos++;
        const arg = this.readArg(depth + 1);
        sub = sub ? [...sub, ...arg] : arg;
        continue;
      }

      if (this.peek() === '^') {
        this.pos++;
        const arg = this.readArg(depth + 1);
        sup = sup ? [...sup, ...arg] : arg;
        continue;
      }

      this.pos = saved;
      break;
    }

    if (!sub && !sup) return atom;

    const useUnderOver = forceUnderOver ?? isUnderOverNode(atom);
    const base = [atom];

    if (sub && sup) {
      return useUnderOver
        ? { kind: 'munderover', base, under: sub, over: sup }
        : { kind: 'msubsup', base, sub, sup };
    }
    if (sub) {
      return useUnderOver
        ? { kind: 'munder', base, under: sub }
        : { kind: 'msub', base, sub };
    }
    return useUnderOver
      ? { kind: 'mover', base, over: sup! }
      : { kind: 'msup', base, sup: sup! };
  }

  private parseAtom(depth: number, singleTokenOnly: boolean): MathNode | null {
    this.skipSpaces();
    if (this.pos >= this.len) return null;
    const ch = this.peek();

    // Braced group { ... }
    if (ch === '{') {
      this.pos++;
      const children = this.parseSequence(depth + 1, { stopAtBrace: true });
      if (this.peek() === '}') this.pos++;
      if (children.length === 1) return children[0];
      return { kind: 'mrow', children };
    }

    // Bare ^ or _ with no base (e.g. "^{2}" at start) -> empty base
    if (ch === '^' || ch === '_') {
      return { kind: 'mrow', children: [] };
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      if (singleTokenOnly) {
        this.pos++;
        return { kind: 'mn', text: ch };
      }
      const start = this.pos;
      while (this.pos < this.len && /[0-9]/.test(this.src[this.pos])) {
        this.pos++;
      }
      if (this.pos + 1 < this.len && this.src[this.pos] === '.' && /[0-9]/.test(this.src[this.pos + 1])) {
        this.pos++;
        while (this.pos < this.len && /[0-9]/.test(this.src[this.pos])) {
          this.pos++;
        }
      }
      return { kind: 'mn', text: this.src.slice(start, this.pos) };
    }

    // Single Latin variable letter
    if (/[A-Za-z]/.test(ch)) {
      this.pos++;
      return { kind: 'mi', text: ch };
    }

    // LaTeX command
    if (ch === '\\') {
      return this.parseCommand(depth);
    }

    // Standard math punctuation & operators
    this.pos++;
    if (ch === '-') return { kind: 'mo', text: '−' };
    if (ch === '*') return { kind: 'mo', text: '∗' };
    if (ch === '~') return { kind: 'mspace', width: '0.25em' };
    if (ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === '|') {
      return { kind: 'mo', text: ch, fence: true };
    }
    if ('+=<>,;:!/.'.includes(ch)) {
      return { kind: 'mo', text: ch };
    }
    // Non-ASCII / Unicode characters
    return { kind: 'mtext', text: ch };
  }

  private parseCommand(depth: number): MathNode | null {
    const cmd = this.readCommandName();

    // Escaped literal punctuation
    if (cmd === '{' || cmd === '}' || cmd === '%' || cmd === '$' || cmd === '#' || cmd === '_' || cmd === '&') {
      return { kind: 'mo', text: cmd, fence: cmd === '{' || cmd === '}' ? true : undefined };
    }
    if (cmd === '|') {
      return { kind: 'mo', text: '‖', fence: true };
    }
    if (cmd === '\\') {
      return { kind: 'mspace', width: '0.5em' };
    }

    // Spacing commands
    if (Object.hasOwn(SPACE_COMMANDS, cmd)) {
      return { kind: 'mspace', width: SPACE_COMMANDS[cmd] };
    }

    // Sizing / style directives (no visual node by themselves)
    if (SIZE_COMMANDS.has(cmd)) {
      return this.parseAtom(depth + 1, false);
    }

    if (IGNORED_COMMANDS.has(cmd)) {
      return null;
    }

    if (cmd === 'label') {
      this.readRawBraceText();
      return null;
    }

    if (cmd === 'hspace' || cmd === 'vspace' || cmd === 'rule') {
      if (this.peek() === '*') this.pos++;
      this.readRawBraceText();
      if (cmd === 'rule') this.readRawBraceText();
      return { kind: 'mspace', width: cmd === 'hspace' || cmd === 'rule' ? '1em' : '0.5em' };
    }

    if (cmd === 'cline' || cmd === 'cmidrule' || cmd === 'label') {
      this.readRawBraceText();
      return null;
    }

    if (cmd === 'multicolumn' || cmd === 'multirow') {
      this.readRawBraceText();
      this.readRawBraceText();
      const arg = this.readArg(depth + 1);
      return arg.length === 1 ? arg[0] : { kind: 'mrow', children: arg };
    }

    if (cmd === 'ref' || cmd === 'eqref') {
      const label = this.readRawBraceText();
      return { kind: 'mtext', text: cmd === 'eqref' ? `(${label})` : label };
    }

    if (cmd === 'tag') {
      if (this.peek() === '*') this.pos++;
      const tag = this.readRawBraceText();
      return { kind: 'mtext', text: `(${tag})` };
    }

    if (Object.hasOwn(TEXT_LOGOS, cmd)) {
      return { kind: 'mtext', text: TEXT_LOGOS[cmd] };
    }

    // Transparent wrappers and decorations (\boxed, \cancel, \mathop, ...)
    if (MATH_WRAPPER_COMMANDS.has(cmd)) {
      if (cmd === 'smash') this.readBracketGroup(depth + 1);
      if (cmd === 'mathchoice') {
        this.readArg(depth + 1);
        this.readArg(depth + 1);
        this.readArg(depth + 1);
      }
      const arg = this.readArg(depth + 1);
      return arg.length === 1 ? arg[0] : { kind: 'mrow', children: arg };
    }

    if (cmd === 'cancelto') {
      const base = this.readArg(depth + 1);
      const target = this.readArg(depth + 1);
      return { kind: 'mover', base, over: target };
    }

    if (cmd === 'textcolor' || cmd === 'colorbox') {
      this.readRawBraceText();
      if (cmd === 'colorbox') this.readRawBraceText();
      const arg = this.readArg(depth + 1);
      return arg.length === 1 ? arg[0] : { kind: 'mrow', children: arg };
    }

    if (cmd === 'fcolorbox') {
      this.readRawBraceText();
      this.readRawBraceText();
      this.readRawBraceText();
      const arg = this.readArg(depth + 1);
      return arg.length === 1 ? arg[0] : { kind: 'mrow', children: arg };
    }

    if (cmd === 'color') {
      this.readRawBraceText();
      return null;
    }

    if (cmd === 'phantom' || cmd === 'hphantom' || cmd === 'vphantom') {
      this.readArg(depth + 1);
      return { kind: 'mspace', width: '0.5em' };
    }

    if (cmd === 'overset' || cmd === 'stackrel') {
      const over = this.readArg(depth + 1);
      const base = this.readArg(depth + 1);
      return { kind: 'mover', base, over };
    }

    if (cmd === 'underset') {
      const under = this.readArg(depth + 1);
      const base = this.readArg(depth + 1);
      return { kind: 'munder', base, under };
    }

    if (Object.hasOwn(X_ARROWS, cmd)) {
      const below = this.readBracketGroup(depth + 1);
      const above = this.readArg(depth + 1);
      const arrow: MathNode = { kind: 'mo', text: X_ARROWS[cmd], stretchy: true };
      if (below && below.length) return { kind: 'munderover', base: [arrow], under: below, over: above };
      return { kind: 'mover', base: [arrow], over: above };
    }

    if (cmd === 'pmod') {
      const arg = this.readArg(depth + 1);
      return {
        kind: 'mrow',
        children: [
          { kind: 'mspace', width: '0.25em' },
          { kind: 'mo', text: '(', fence: true },
          { kind: 'mo', text: 'mod' },
          { kind: 'mspace', width: '0.167em' },
          ...arg,
          { kind: 'mo', text: ')', fence: true }
        ]
      };
    }

    if (cmd === 'bmod' || cmd === 'mod') {
      return { kind: 'mo', text: 'mod' };
    }

    if (cmd === 'not') {
      const next = this.parseAtom(depth + 1, true);
      if (!next) return { kind: 'mo', text: '¬' };
      const text = next.kind === 'mo' || next.kind === 'mi' || next.kind === 'mtext' ? next.text : '';
      const negated = NEGATED_SYMBOLS[text];
      if (negated) return { kind: 'mo', text: negated };
      return { kind: 'mrow', children: [{ kind: 'mo', text: '¬' }, next] };
    }

    if (cmd === 'substack') {
      const body = this.readRawBraceText();
      const lines = body.split(/\\\\/);
      const rows: MathNode[][][] = lines.map((line) => [latexToMathNodes(line)]);
      return { kind: 'mtable', rows };
    }

    if (cmd === 'operatorname') {
      if (this.peek() === '*') this.pos++;
      const text = this.readRawBraceText();
      return { kind: 'mo', text };
    }

    if (cmd === 'end') {
      this.readRawBraceText();
      return null;
    }

    // Fractions
    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
      const numerator = this.readArg(depth + 1);
      const denominator = this.readArg(depth + 1);
      return { kind: 'mfrac', numerator, denominator };
    }

    if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
      const top = this.readArg(depth + 1);
      const bottom = this.readArg(depth + 1);
      return {
        kind: 'mtable',
        rows: [[top], [bottom]],
        open: '(',
        close: ')'
      };
    }

    // Roots
    if (cmd === 'sqrt') {
      const index = this.readBracketGroup(depth + 1);
      const content = this.readArg(depth + 1);
      if (index && index.length > 0) {
        return { kind: 'mroot', content, index };
      }
      return { kind: 'msqrt', content };
    }

    // Text mode commands
    if (TEXT_COMMANDS.has(cmd)) {
      const text = this.readRawBraceText();
      return { kind: 'mtext', text };
    }

    // Font variant commands (\mathbf, \mathrm, \mathbb, \mathcal, \mathfrak, etc.)
    if (Object.hasOwn(FONT_VARIANTS, cmd)) {
      const variant = FONT_VARIANTS[cmd];
      const arg = this.readArg(depth + 1);
      const styled = applyVariant(arg, variant);
      return styled.length === 1 ? styled[0] : { kind: 'mrow', children: styled };
    }

    // Accents & decorations (\hat, \bar, \vec, \tilde, \dot, \overline, \underline, etc.)
    if (Object.hasOwn(ACCENT_MAP, cmd)) {
      const spec = ACCENT_MAP[cmd];
      const base = this.readArg(depth + 1);
      const mark: MathNode[] = [{ kind: 'mo', text: spec.symbol, stretchy: true }];
      if (spec.position === 'over') {
        return { kind: 'mover', base, over: mark, accent: spec.accent };
      }
      return { kind: 'munder', base, under: mark, accentunder: spec.accent };
    }

    // \left ... \right stretchy delimiters
    if (cmd === 'left') {
      const open = this.readDelimiter();
      const inner = this.parseSequence(depth + 1, { stopAtRight: true });
      let close = '';
      if (this.peekCommand() === 'right') {
        this.readCommandName();
        close = this.readDelimiter();
      }
      const children: MathNode[] = [];
      if (open) children.push({ kind: 'mo', text: open, stretchy: true, fence: true });
      children.push(...inner);
      if (close) children.push({ kind: 'mo', text: close, stretchy: true, fence: true });
      return { kind: 'mrow', children };
    }

    if (cmd === 'right' || cmd === 'middle') {
      const close = this.readDelimiter();
      return close ? { kind: 'mo', text: close, stretchy: true, fence: cmd === 'right' } : null;
    }

    // Environments (\begin{pmatrix}...\end{pmatrix}, etc.)
    if (cmd === 'begin') {
      const envName = this.readRawBraceText().trim();
      return this.parseEnvironment(envName, depth + 1);
    }

    // Big operators (\sum, \int, \prod, ...)
    if (Object.hasOwn(BIG_OPERATORS, cmd)) {
      return { kind: 'mo', text: BIG_OPERATORS[cmd].symbol, largeop: true };
    }

    // Named functions (\lim, \sin, \cos, \log, ...)
    if (NAMED_FUNCTIONS.has(cmd)) {
      return { kind: 'mo', text: cmd };
    }

    // Greek letters
    if (Object.hasOwn(GREEK_LOWER, cmd)) {
      return { kind: 'mi', text: GREEK_LOWER[cmd] };
    }
    if (Object.hasOwn(GREEK_UPPER, cmd)) {
      return { kind: 'mi', text: GREEK_UPPER[cmd], variant: 'normal' };
    }

    // Named identifier symbols
    if (Object.hasOwn(MATH_IDENT_SYMBOLS, cmd)) {
      return { kind: 'mi', text: MATH_IDENT_SYMBOLS[cmd] };
    }

    // Math operators, relations, arrows, set/logic symbols
    if (Object.hasOwn(MATH_OPERATORS, cmd)) {
      const text = MATH_OPERATORS[cmd];
      const fence =
        text === '⟨' || text === '⟩' || text === '⌊' || text === '⌋' || text === '⌈' || text === '⌉' || text === '|' || text === '‖'
          ? true
          : undefined;
      return { kind: 'mo', text, fence };
    }

    // Unknown command -> readable plain text fallback (never leak a raw backslash command)
    if (cmd.length === 1 && !/[A-Za-z]/.test(cmd)) {
      return { kind: 'mo', text: cmd };
    }
    return { kind: 'mtext', text: cmd };
  }

  private parseEnvironment(envName: string, depth: number): MathNode {
    if (depth > MAX_LATEX_DEPTH) {
      throw new Error('LaTeX environment depth exceeded');
    }

    // \begin{array}{ccc} consumes column spec argument
    if (['array', 'array*', 'alignat', 'alignat*', 'alignedat', 'subarray'].includes(envName)) {
      this.readRawBraceText();
    }

    const delims = ENV_DELIMITERS[envName] ?? {};
    const rows: MathNode[][][] = [];
    let currentRow: MathNode[][] = [];

    while (this.pos < this.len) {
      this.tick();
      const cell = this.parseSequence(depth + 1, {
        stopAtEnvEnd: envName,
        stopAtCellOrRow: true
      });
      currentRow.push(cell);

      this.skipSpaces();
      if (this.pos >= this.len) break;

      if (this.peek() === '&') {
        this.pos++;
        continue;
      }

      if (this.peek() === '\\') {
        const nextCmd = this.peekCommand();
        if (nextCmd === '\\') {
          this.readCommandName();
          // Optional row spacing e.g. \\[4pt]
          const saved = this.pos;
          this.skipSpaces();
          if (this.peek() === '[') {
            this.pos++;
            while (this.pos < this.len && this.src[this.pos] !== ']') this.pos++;
            if (this.peek() === ']') this.pos++;
          } else {
            this.pos = saved;
          }
          rows.push(currentRow);
          currentRow = [];
          continue;
        }
        if (nextCmd === 'end') {
          this.readCommandName();
          this.readRawBraceText();
          break;
        }
      }
      break;
    }

    if (currentRow.length > 0 && (currentRow.length > 1 || currentRow[0].length > 0)) {
      rows.push(currentRow);
    }

    return {
      kind: 'mtable',
      rows,
      ...(delims.open ? { open: delims.open } : {}),
      ...(delims.close ? { close: delims.close } : {})
    };
  }
}

/**
 * Converts a LaTeX math expression into a safe structured MathML AST.
 * Never throws: degrades gracefully to plain `mtext` nodes on failure or complexity overflow.
 */
export interface MathTextSegment {
  type: 'text' | 'math';
  text?: string;
  math?: string;
  display?: boolean;
}

/**
 * Splits plain text (for example text nodes inside generated HTML documents) into
 * plain segments and `$...$` / `$$...$$` math segments so both previews and PDF can render formulas.
 */
export function splitMathSegments(text: string): MathTextSegment[] {
  if (!text) return [];
  const out: MathTextSegment[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\$([^\s$](?:[^$\n]*[^\s$])?)\$/g;
  let last = 0;
  for (const match of text.matchAll(re)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ type: 'text', text: text.slice(last, index) });
    if (match[1] !== undefined) out.push({ type: 'math', math: match[1].trim(), display: true });
    else if (match[2] !== undefined) out.push({ type: 'math', math: match[2].trim(), display: false });
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out.length ? out : [{ type: 'text', text }];
}

export function latexToMathNodes(latex: string): MathNode[] {
  const source = typeof latex === 'string' ? latex.trim() : '';
  if (!source) return [];
  try {
    const parser = new LatexParser(source);
    const nodes = parser.parseSequence(0);
    return nodes.length > 0 ? nodes : [{ kind: 'mtext', text: source }];
  } catch {
    return [{ kind: 'mtext', text: source }];
  }
}

// ---------- Markdown Inline Parser ----------

const MAX_INLINE_DEPTH = 16;

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

function pushText(out: MdInline[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === 'text') {
    last.text += text;
  } else {
    out.push({ type: 'text', text });
  }
}

function findMatchingDelim(src: string, from: number, delim: string, allowIntraword: boolean): number {
  let i = from;
  const dLen = delim.length;
  while (i <= src.length - dLen) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') {
      // Skip over inline code spans
      let ticks = 0;
      while (i + ticks < src.length && src[i + ticks] === '`') ticks++;
      const closeIdx = findClosingBackticks(src, i + ticks, ticks);
      if (closeIdx >= 0) {
        i = closeIdx + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    if (src.startsWith(delim, i)) {
      // Avoid matching a longer run when looking for single '*' or '_'
      if (dLen === 1 && src[i + 1] === delim) {
        i += 2;
        continue;
      }
      // For closing '**' / '__' inside '***' / '___' (e.g. **bold *italic***), match the trailing pair
      if (dLen === 2 && src[i + 2] === delim[0] && !/\s/.test(src[i - 1])) {
        i++;
        continue;
      }
      const prev = src[i - 1];
      const next = src[i + dLen];
      if (!/\s/.test(prev) && (allowIntraword || !isWordChar(next))) {
        return i;
      }
    }
    i++;
  }
  return -1;
}

function findClosingBackticks(src: string, from: number, count: number): number {
  let i = from;
  while (i < src.length) {
    if (src[i] === '`') {
      let run = 0;
      while (i + run < src.length && src[i + run] === '`') run++;
      if (run === count) return i;
      i += run;
    } else {
      i++;
    }
  }
  return -1;
}

function parseLinkAt(
  src: string,
  start: number,
  depth: number
): { node: MdInline[]; nextIndex: number } | null {
  // src[start] === '['
  let i = start + 1;
  let bracketDepth = 1;
  while (i < src.length && bracketDepth > 0) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < src.length && src[i + ticks] === '`') ticks++;
      const close = findClosingBackticks(src, i + ticks, ticks);
      i = close >= 0 ? close + ticks : i + ticks;
      continue;
    }
    if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth--;
    if (bracketDepth > 0) i++;
  }
  if (bracketDepth !== 0 || src[i] !== ']') return null;
  const labelRaw = src.slice(start + 1, i);
  if (src[i + 1] !== '(') return null;

  let cursor = i + 2;
  while (cursor < src.length && /[ \t]/.test(src[cursor])) cursor++;

  let rawUrl = '';
  if (src[cursor] === '<') {
    cursor++;
    const urlStart = cursor;
    while (cursor < src.length && src[cursor] !== '>' && src[cursor] !== '\n') {
      if (src[cursor] === '\\') cursor += 2;
      else cursor++;
    }
    if (src[cursor] !== '>') return null;
    rawUrl = src.slice(urlStart, cursor);
    cursor++;
  } else {
    const urlStart = cursor;
    let parenDepth = 0;
    while (cursor < src.length) {
      const ch = src[cursor];
      if (ch === '\\' && cursor + 1 < src.length) {
        cursor += 2;
        continue;
      }
      if (ch === '(') {
        parenDepth++;
        cursor++;
      } else if (ch === ')') {
        if (parenDepth === 0) break;
        parenDepth--;
        cursor++;
      } else if (/\s/.test(ch)) {
        break;
      } else {
        cursor++;
      }
    }
    rawUrl = src.slice(urlStart, cursor);
  }

  // Optional title
  while (cursor < src.length && /\s/.test(src[cursor])) cursor++;
  let title: string | undefined;
  if (src[cursor] === '"' || src[cursor] === "'") {
    const quote = src[cursor++];
    const titleStart = cursor;
    while (cursor < src.length && src[cursor] !== quote) {
      if (src[cursor] === '\\' && cursor + 1 < src.length) cursor += 2;
      else cursor++;
    }
    if (src[cursor] !== quote) return null;
    title = src.slice(titleStart, cursor);
    cursor++;
    while (cursor < src.length && /\s/.test(src[cursor])) cursor++;
  }

  if (src[cursor] !== ')') return null;

  const children = parseInlineInternal(labelRaw, depth + 1);
  const safeHref = sanitizeUrl(rawUrl);
  if (!safeHref) {
    // Reject dangerous protocols (javascript:, data:, vbscript:, etc.): degrade to safe inline label.
    return { node: children, nextIndex: cursor + 1 };
  }

  const linkNode: MdInline = title
    ? { type: 'link', href: safeHref, title, children }
    : { type: 'link', href: safeHref, children };
  return { node: [linkNode], nextIndex: cursor + 1 };
}

function findInlineDollarEnd(src: string, from: number): number {
  let i = from;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '\n' && src[i + 1] === '\n') {
      return -1;
    }
    if (ch === '$') {
      if (i > from && !/\s/.test(src[i - 1]) && !/[0-9]/.test(src[i + 1] ?? '')) {
        return i;
      }
      return -1;
    }
    i++;
  }
  return -1;
}

function findInlineEscapedMathEnd(src: string, from: number, closeChar?: string, doubleEscaped?: boolean): number {
  let i = from;
  const close = closeChar ?? ')';
  while (i < src.length) {
    if (src[i] === '\n' && src[i + 1] === '\n') return -1;
    if (doubleEscaped) {
      if (src[i] === '\\' && src[i + 1] === '\\' && src[i + 2] === close) return i;
      i++;
      continue;
    }
    if (src[i] === '\\') {
      if (src[i + 1] === close) return i;
      i += 2;
      continue;
    }
    i++;
  }
  return -1;
}

function findInlineDoubleDollarEnd(src: string, from: number): number {
  let i = from;
  while (i < src.length - 1) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === '\n' && src[i + 1] === '\n') return -1;
    if (src[i] === '$' && src[i + 1] === '$') return i;
    i++;
  }
  return -1;
}

function parseInlineInternal(src: string, depth: number): MdInline[] {
  if (!src) return [];
  if (depth > MAX_INLINE_DEPTH) {
    return [{ type: 'text', text: src }];
  }

  const out: MdInline[] = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];

    // Hard line break: 2+ spaces followed by '\n', or '\\\n'
    if (ch === ' ' && src[i + 1] === ' ') {
      let j = i;
      while (j < len && src[j] === ' ') j++;
      if (src[j] === '\n') {
        out.push({ type: 'break' });
        i = j + 1;
        continue;
      }
    }

    // Backslash: inline math \(...\), \[...\], double-escaped \\(...\\), hard break \\\n, or escapes
    if (ch === '\\') {
      const next = src[i + 1];
      if (next === '(' || next === '[') {
        const closeChar = next === '(' ? ')' : ']';
        const end = findInlineEscapedMathEnd(src, i + 2, closeChar, false);
        if (end > i + 2) {
          const raw = src.slice(i + 2, end).trim();
          out.push({ type: 'math', raw, nodes: latexToMathNodes(raw) });
          i = end + 2;
          continue;
        }
      }
      if (next === '\\' && (src[i + 2] === '(' || src[i + 2] === '[')) {
        const closeChar = src[i + 2] === '(' ? ')' : ']';
        const end = findInlineEscapedMathEnd(src, i + 3, closeChar, true);
        if (end > i + 3) {
          const raw = src.slice(i + 3, end).trim();
          out.push({ type: 'math', raw, nodes: latexToMathNodes(raw) });
          i = end + 3;
          continue;
        }
      }
      if (next === '\n') {
        out.push({ type: 'break' });
        i += 2;
        continue;
      }
      if (next && /[\\`*_{}[\]()#+\-.!~|$<>]/.test(next)) {
        pushText(out, next);
        i += 2;
        continue;
      }
      pushText(out, '\\');
      i++;
      continue;
    }

    // Inline code span
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < len && src[i + ticks] === '`') ticks++;
      const close = findClosingBackticks(src, i + ticks, ticks);
      if (close >= 0) {
        let code = src.slice(i + ticks, close).replace(/\n/g, ' ');
        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code)) {
          code = code.slice(1, -1);
        }
        out.push({ type: 'code', code });
        i = close + ticks;
        continue;
      }
      pushText(out, '`'.repeat(ticks));
      i += ticks;
      continue;
    }

    // Inline math $$...$$ or $...$
    if (ch === '$') {
      if (src[i + 1] === '$') {
        const end = findInlineDoubleDollarEnd(src, i + 2);
        if (end > i + 2) {
          const raw = src.slice(i + 2, end).trim();
          out.push({ type: 'math', raw, nodes: latexToMathNodes(raw) });
          i = end + 2;
          continue;
        }
      }
      if (src[i + 1] !== '$' && src[i + 1] !== undefined && !/\s/.test(src[i + 1])) {
        const end = findInlineDollarEnd(src, i + 1);
        if (end > i + 1) {
          const raw = src.slice(i + 1, end).trim();
          out.push({ type: 'math', raw, nodes: latexToMathNodes(raw) });
          i = end + 1;
          continue;
        }
      }
      pushText(out, '$');
      i++;
      continue;
    }

    // Markdown link [label](url)
    if (ch === '[') {
      const parsed = parseLinkAt(src, i, depth);
      if (parsed) {
        for (const n of parsed.node) {
          if (n.type === 'text') pushText(out, n.text);
          else out.push(n);
        }
        i = parsed.nextIndex;
        continue;
      }
      pushText(out, '[');
      i++;
      continue;
    }

    // Safe autolink <https://...> / <http://...> / <mailto:...>
    if (ch === '<') {
      const gt = src.indexOf('>', i + 1);
      if (gt > i + 1) {
        const candidate = src.slice(i + 1, gt);
        if (!/\s/.test(candidate)) {
          const safeHref = sanitizeUrl(candidate);
          if (safeHref) {
            out.push({ type: 'link', href: safeHref, children: [{ type: 'text', text: candidate }] });
            i = gt + 1;
            continue;
          }
        }
      }
      // Raw HTML tags like <script> stay strictly plain text.
      pushText(out, '<');
      i++;
      continue;
    }

    // Strikethrough ~~text~~
    if (ch === '~' && src[i + 1] === '~' && src[i + 2] && !/\s/.test(src[i + 2])) {
      const end = findMatchingDelim(src, i + 2, '~~', true);
      if (end > i + 2) {
        out.push({ type: 'del', children: parseInlineInternal(src.slice(i + 2, end), depth + 1) });
        i = end + 2;
        continue;
      }
    }

    // Strong + Em: ***text*** or ___text___
    if ((ch === '*' || ch === '_') && src.startsWith(ch.repeat(3), i)) {
      const allowIntraword = ch === '*';
      if ((allowIntraword || !isWordChar(src[i - 1])) && src[i + 3] && !/\s/.test(src[i + 3])) {
        const end = findMatchingDelim(src, i + 3, ch.repeat(3), allowIntraword);
        if (end > i + 3) {
          const inner = parseInlineInternal(src.slice(i + 3, end), depth + 1);
          out.push({ type: 'strong', children: [{ type: 'em', children: inner }] });
          i = end + 3;
          continue;
        }
      }
    }

    // Strong: **text** or __text__
    if ((ch === '*' || ch === '_') && src[i + 1] === ch) {
      const allowIntraword = ch === '*';
      if ((allowIntraword || !isWordChar(src[i - 1])) && src[i + 2] && !/\s/.test(src[i + 2])) {
        const end = findMatchingDelim(src, i + 2, ch + ch, allowIntraword);
        if (end > i + 2) {
          out.push({ type: 'strong', children: parseInlineInternal(src.slice(i + 2, end), depth + 1) });
          i = end + 2;
          continue;
        }
      }
    }

    // Emphasis: *text* or _text_
    if (ch === '*' || ch === '_') {
      const allowIntraword = ch === '*';
      if ((allowIntraword || !isWordChar(src[i - 1])) && src[i + 1] && !/\s/.test(src[i + 1])) {
        const end = findMatchingDelim(src, i + 1, ch, allowIntraword);
        if (end > i + 1) {
          out.push({ type: 'em', children: parseInlineInternal(src.slice(i + 1, end), depth + 1) });
          i = end + 1;
          continue;
        }
      }
    }

    pushText(out, ch);
    i++;
  }

  return out;
}

/** Parses Markdown inline formatting, safe links, and inline math into AST nodes. */
export function parseInline(source: string): MdInline[] {
  return parseInlineInternal(source, 0);
}

// ---------- Markdown Block Parser ----------

const HEADING_RE = /^[ ]{0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/;
const FENCE_RE = /^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/;
const HR_RE = /^[ ]{0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const BLOCKQUOTE_RE = /^[ ]{0,3}> ?(.*)$/;
const UL_RE = /^([ ]{0,3})([-*+])[ \t]+(.*)$/;
const OL_RE = /^([ ]{0,3})(\d{1,9})[.)][ \t]+(.*)$/;
const TASK_RE = /^\[([ xX])\][ \t]+(.*)$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let cur = '';
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < trimmed.length && trimmed[i + ticks] === '`') ticks++;
      const close = findClosingBackticks(trimmed, i + ticks, ticks);
      if (close >= 0) {
        cur += trimmed.slice(i, close + ticks);
        i = close + ticks;
        continue;
      }
      cur += '`'.repeat(ticks);
      i += ticks;
      continue;
    }
    // A literal `|` inside math (e.g. determinant/absolute value `$|A| \neq 0$`)
    // is math content, not a table column separator. Keep the whole math span.
    if (ch === '$') {
      if (trimmed[i + 1] === '$') {
        const close = findInlineDoubleDollarEnd(trimmed, i + 2);
        if (close >= 0) {
          cur += trimmed.slice(i, close + 2);
          i = close + 2;
          continue;
        }
      } else if (trimmed[i + 1] !== undefined && !/\s/.test(trimmed[i + 1])) {
        const end = findInlineDollarEnd(trimmed, i + 1);
        if (end > i + 1) {
          cur += trimmed.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === '\\' && (trimmed[i + 1] === '(' || trimmed[i + 1] === '[')) {
      const closeChar = trimmed[i + 1] === '(' ? ')' : ']';
      const end = findInlineEscapedMathEnd(trimmed, i + 2, closeChar, false);
      if (end > i + 2) {
        cur += trimmed.slice(i, end + 2);
        i = end + 2;
        continue;
      }
    }
    if (ch === '\\' && trimmed[i + 1] === '\\' && (trimmed[i + 2] === '(' || trimmed[i + 2] === '[')) {
      const closeChar = trimmed[i + 2] === '(' ? ')' : ']';
      const end = findInlineEscapedMathEnd(trimmed, i + 3, closeChar, true);
      if (end > i + 3) {
        cur += trimmed.slice(i, end + 3);
        i = end + 3;
        continue;
      }
    }
    if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableDelimiterRow(line: string): TableAlign[] | null {
  if (!line.includes('-')) return null;
  if (!line.includes('|') && !/^\s*:?-+:?\s*$/.test(line)) return null;
  const rawCells = splitTableRow(line);
  if (rawCells.length === 0) return null;
  const alignments: TableAlign[] = [];
  for (const cell of rawCells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) alignments.push('center');
    else if (left) alignments.push('left');
    else if (right) alignments.push('right');
    else alignments.push(null);
  }
  return alignments;
}

function isTableStart(lines: string[], idx: number): { alignments: TableAlign[]; headerCells: string[] } | null {
  if (idx + 1 >= lines.length) return null;
  const headerLine = lines[idx];
  const delimLine = lines[idx + 1];
  if (!headerLine.includes('|') && !delimLine.includes('|')) return null;
  const alignments = parseTableDelimiterRow(delimLine);
  if (!alignments) return null;
  const headerCells = splitTableRow(headerLine);
  if (headerCells.length !== alignments.length) return null;
  return { alignments, headerCells };
}

function isBlockMathStart(line: string): 'dollar' | 'bracket' | null {
  const trimmed = line.trim();
  if (trimmed.startsWith('$$')) return 'dollar';
  if (trimmed.startsWith('\\[')) return 'bracket';
  return null;
}

function isBlockInterrupt(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line.trim()) return true;
  if (HEADING_RE.test(line)) return true;
  if (FENCE_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (isBlockMathStart(line) !== null) return true;
  if (isTableStart(lines, idx) !== null) return true;
  if (HR_RE.test(line)) return true;
  if (UL_RE.test(line) || OL_RE.test(line)) return true;
  return false;
}

const MD_ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+[^\n]*)?(?:\n|$)/i;
const MD_ALERT_STRIP_RE = /^\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i;

function extractBlockquoteAlert(inner: MdBlock[]): { alert?: MdAlert; blocks: MdBlock[] } {
  const first = inner[0];
  if (!first || first.type !== 'paragraph') return { blocks: inner };
  const firstInline = first.children[0];
  if (!firstInline || firstInline.type !== 'text') return { blocks: inner };
  const trimmed = firstInline.text.replace(/^\s+/, '');
  if (!MD_ALERT_RE.test(trimmed)) return { blocks: inner };
  const alert = trimmed.slice(2, trimmed.indexOf(']')).toLowerCase() as MdAlert;
  const rest = firstInline.text.replace(MD_ALERT_STRIP_RE, '');
  const children: MdInline[] = [];
  if (rest.trim()) children.push({ type: 'text', text: rest });
  children.push(...first.children.slice(1));
  const blocks = [...inner];
  if (children.length) blocks[0] = { ...first, children };
  else blocks.shift();
  return { alert, blocks };
}

function parseBlocks(lines: string[], depth: number): MdBlock[] {
  const blocks: MdBlock[] = [];
  let i = 0;
  const len = lines.length;

  while (i < len) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = fenceMatch[2].trim().split(/\s+/)[0] ?? '';
      const codeLines: string[] = [];
      let closed = false;
      i++;
      while (i < len) {
        const cur = lines[i];
        const trimmedStart = cur.replace(/^[ ]{0,3}/, '');
        let run = 0;
        while (run < trimmedStart.length && trimmedStart[run] === fenceChar) run++;
        if (run >= fenceLen && trimmedStart.slice(run).trim() === '') {
          closed = true;
          i++;
          break;
        }
        codeLines.push(cur);
        i++;
      }
      blocks.push({
        type: 'code',
        lang,
        code: codeLines.join('\n'),
        ...(closed ? {} : { unclosed: true })
      });
      continue;
    }

    // Block math: $$...$$ or \[...\]
    const mathKind = isBlockMathStart(line);
    if (mathKind) {
      const trimmed = line.trim();
      const openDelim = mathKind === 'dollar' ? '$$' : '\\[';
      const closeDelim = mathKind === 'dollar' ? '$$' : '\\]';
      const afterOpen = trimmed.slice(openDelim.length);

      // Single-line form: $$ ... $$ or \[ ... \] (any trailing text stays ordinary Markdown)
      const singleCloseIdx = afterOpen.indexOf(closeDelim);
      if (singleCloseIdx >= 0) {
        const raw = afterOpen.slice(0, singleCloseIdx).trim();
        const trailing = afterOpen.slice(singleCloseIdx + closeDelim.length);
        blocks.push({ type: 'math', raw, nodes: latexToMathNodes(raw) });
        if (trailing.trim()) {
          lines[i] = trailing.replace(/^[ \t]+/, '');
        } else {
          i++;
        }
        continue;
      }

      // Multi-line form
      const mathLines: string[] = [];
      if (afterOpen.trim()) mathLines.push(afterOpen.trim());
      i++;
      while (i < len) {
        const cur = lines[i];
        const closeIdx = cur.indexOf(closeDelim);
        if (closeIdx >= 0) {
          const before = cur.slice(0, closeIdx).trimEnd();
          if (before.trim()) mathLines.push(before);
          const trailing = cur.slice(closeIdx + closeDelim.length);
          if (trailing.trim()) {
            lines[i] = trailing.replace(/^[ \t]+/, '');
          } else {
            i++;
          }
          break;
        }
        mathLines.push(cur);
        i++;
      }
      const raw = mathLines.join('\n').trim();
      blocks.push({ type: 'math', raw, nodes: latexToMathNodes(raw) });
      continue;
    }

    // ATX Heading (h1-h6)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const text = (headingMatch[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim();
      blocks.push({ type: 'heading', level, children: parseInline(text) });
      i++;
      continue;
    }

    // GFM Table (checked before HR so delimiter line isn't treated as HR)
    const tableStart = isTableStart(lines, i);
    if (tableStart) {
      const { alignments, headerCells } = tableStart;
      const colCount = alignments.length;
      const headers = headerCells.map((cell) => parseInline(cell));
      const rows: MdInline[][][] = [];
      i += 2;
      while (i < len && lines[i].trim() && lines[i].includes('|')) {
        if (FENCE_RE.test(lines[i]) || BLOCKQUOTE_RE.test(lines[i]) || HEADING_RE.test(lines[i])) break;
        const rawCells = splitTableRow(lines[i]);
        const normalized: MdInline[][] = [];
        for (let c = 0; c < colCount; c++) {
          normalized.push(parseInline(rawCells[c] ?? ''));
        }
        rows.push(normalized);
        i++;
      }
      blocks.push({ type: 'table', alignments, headers, rows });
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < len) {
        const m = lines[i].match(BLOCKQUOTE_RE);
        if (!m) break;
        quoteLines.push(m[1]);
        i++;
      }
      const inner = depth < MAX_INLINE_DEPTH ? parseBlocks(quoteLines, depth + 1) : [{ type: 'paragraph' as const, children: parseInline(quoteLines.join('\n')) }];
      const { alert, blocks: quoteBlocks } = extractBlockquoteAlert(inner);
      blocks.push({ type: 'blockquote', blocks: quoteBlocks, ...(alert ? { alert } : {}) });
      continue;
    }

    // List (unordered or ordered)
    const ulMatch = line.match(UL_RE);
    const olMatch = ulMatch ? null : line.match(OL_RE);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const start = olMatch ? Number.parseInt(olMatch[2], 10) : undefined;
      const items: MdListItem[] = [];

      while (i < len) {
        const m = ordered ? lines[i].match(OL_RE) : lines[i].match(UL_RE);
        if (!m) break;

        const markerIndent = m[1].length + m[2].length + (ordered ? 2 : 1);
        let firstLine = m[3];
        let checked: boolean | undefined;
        const taskMatch = firstLine.match(TASK_RE);
        if (taskMatch) {
          checked = taskMatch[1].toLowerCase() === 'x';
          firstLine = taskMatch[2];
        }

        const itemParaLines: string[] = [firstLine];
        const nestedLines: string[] = [];
        i++;

        while (i < len) {
          const next = lines[i];
          if (!next.trim()) {
            // Blank line ends list unless followed by indented continuation
            if (i + 1 < len && /^[ ]{2,}\S/.test(lines[i + 1])) {
              nestedLines.push('');
              i++;
              continue;
            }
            break;
          }
          const leadingSpaces = next.match(/^[ ]*/)?.[0].length ?? 0;
          if (leadingSpaces >= Math.max(2, Math.min(markerIndent, 4))) {
            const dedented = next.slice(Math.min(leadingSpaces, Math.max(2, markerIndent)));
            if (nestedLines.length > 0 || UL_RE.test(dedented) || OL_RE.test(dedented) || FENCE_RE.test(dedented) || BLOCKQUOTE_RE.test(dedented)) {
              nestedLines.push(dedented);
            } else {
              itemParaLines.push(dedented.trim());
            }
            i++;
            continue;
          }
          // Another sibling item of the same list type or different block
          break;
        }

        const item: MdListItem = {
          children: parseInline(itemParaLines.join('\n'))
        };
        if (checked !== undefined) item.checked = checked;
        if (nestedLines.length > 0 && depth < MAX_INLINE_DEPTH) {
          const nestedBlocks = parseBlocks(nestedLines, depth + 1);
          if (nestedBlocks.length > 0) item.blocks = nestedBlocks;
        }
        items.push(item);
      }

      const listBlock: MdBlock =
        ordered && start !== undefined && start !== 1
          ? { type: 'list', ordered, start, items }
          : { type: 'list', ordered, items };
      blocks.push(listBlock);
      continue;
    }

    // Paragraph (collect contiguous lines until a block interrupt)
    const paraLines: string[] = [line];
    i++;
    while (i < len && !isBlockInterrupt(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({ type: 'paragraph', children: parseInline(paraLines.join('\n')) });
  }

  return blocks;
}

/**
 * Parses Markdown + GFM + LaTeX math into a pure, safe AST for declarative rendering.
 * Never produces raw HTML strings.
 */
export function parseMarkdown(source: string): MdBlock[] {
  if (!source) return [];
  const normalized = normalizeMathMarkdown(source.replace(/\r\n?/g, '\n'));
  const lines = normalized.split('\n');
  return parseBlocks(lines, 0);
}

// ---------- Compatibility Helper: Flatten Markdown AST to Plain Text Blocks ----------

function inlineToPlainText(nodes: MdInline[]): string {
  let out = '';
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        out += node.text;
        break;
      case 'code':
        out += node.code;
        break;
      case 'math':
        out += node.raw;
        break;
      case 'break':
        out += '\n';
        break;
      case 'strong':
      case 'em':
      case 'del':
      case 'link':
        out += inlineToPlainText(node.children);
        break;
    }
  }
  return out;
}

function collectPlainBlocks(mdBlocks: MdBlock[], out: Block[]): void {
  for (const block of mdBlocks) {
    switch (block.type) {
      case 'heading': {
        const type: BlockType = block.level === 1 ? 'h1' : block.level === 2 ? 'h2' : 'h3';
        const text = inlineToPlainText(block.children).trim();
        if (text) out.push({ type, text });
        break;
      }
      case 'paragraph': {
        const text = inlineToPlainText(block.children).trim();
        if (text) out.push({ type: 'p', text });
        break;
      }
      case 'blockquote': {
        const inner: Block[] = [];
        collectPlainBlocks(block.blocks, inner);
        for (const b of inner) {
          out.push({ type: 'quote', text: b.text });
        }
        break;
      }
      case 'list': {
        for (const item of block.items) {
          const text = inlineToPlainText(item.children).trim();
          if (text) out.push({ type: 'li', text });
          if (item.blocks) collectPlainBlocks(item.blocks, out);
        }
        break;
      }
      case 'code': {
        if (block.code.trim()) out.push({ type: 'pre', text: block.code });
        break;
      }
      case 'table': {
        const headerText = block.headers.map((h) => inlineToPlainText(h).trim()).join(' | ').trim();
        if (headerText) out.push({ type: 'p', text: headerText });
        for (const row of block.rows) {
          const rowText = row.map((c) => inlineToPlainText(c).trim()).join(' | ').trim();
          if (rowText) out.push({ type: 'p', text: rowText });
        }
        break;
      }
      case 'math': {
        if (block.raw.trim()) out.push({ type: 'p', text: block.raw });
        break;
      }
      case 'hr':
        break;
    }
  }
}

/** Converts Markdown source into plain-text `Block[]` compatible with the base article reader. */
export function markdownToBlocks(source: string): Block[] {
  const out: Block[] = [];
  collectPlainBlocks(parseMarkdown(source), out);
  return out;
}

// ---------- AI Math / LaTeX Review & Normalization ----------

const KNOWN_LATEX_COMMANDS = new Set<string>([
  ...Object.keys(GREEK_LOWER),
  ...Object.keys(GREEK_UPPER),
  ...Object.keys(MATH_OPERATORS),
  ...Object.keys(MATH_IDENT_SYMBOLS),
  ...Object.keys(BIG_OPERATORS),
  ...Array.from(NAMED_FUNCTIONS),
  ...Object.keys(ACCENT_MAP),
  ...Object.keys(FONT_VARIANTS),
  ...Array.from(TEXT_COMMANDS),
  ...Object.keys(SPACE_COMMANDS),
  ...Array.from(SIZE_COMMANDS),
  ...Array.from(MATH_WRAPPER_COMMANDS),
  ...Array.from(IGNORED_COMMANDS),
  ...Object.keys(X_ARROWS),
  ...Object.keys(TEXT_LOGOS),
  'frac', 'dfrac', 'tfrac', 'cfrac', 'binom', 'dbinom', 'tbinom', 'sqrt', 'left', 'right',
  'begin', 'end', 'operatorname', 'not', 'substack', 'pmod', 'mod', 'bmod', 'color',
  'textcolor', 'colorbox', 'fcolorbox', 'hspace', 'vspace', 'tag', 'label', 'cancelto',
  'phantom', 'hphantom', 'vphantom', 'overset', 'underset', 'stackrel', 'ref', 'eqref',
  'limits', 'nolimits', 'nonumber', 'notag', 'allowbreak', 'nobreak', 'ignorespaces',
  'middle', 'cline', 'cmidrule', 'multicolumn', 'multirow', 'rule'
]);

export interface MathAuditResult {
  ok: boolean;
  fatal: string[];
  warnings: string[];
  issues: string[];
  normalized: string;
  changed: boolean;
}

function scanLatexCommandTokens(raw: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < raw.length) {
    if (raw[i] !== '\\') {
      i++;
      continue;
    }
    const next = raw[i + 1];
    if (next === '\\') {
      i += 2;
      continue;
    }
    if (next && /[A-Za-z]/.test(next)) {
      let j = i + 1;
      while (j < raw.length && /[A-Za-z]/.test(raw[j])) j++;
      tokens.push(raw.slice(i + 1, j));
      i = j;
      continue;
    }
    i += 2;
  }
  return tokens;
}

function auditLatexRaw(raw: string, fatal: Set<string>, warnings: Set<string>): void {
  if (!raw.trim()) {
    fatal.add('empty-math');
    return;
  }
  let braceDepth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && (raw[i + 1] === '{' || raw[i + 1] === '}')) {
      i++;
      continue;
    }
    if (ch === '{') braceDepth++;
    else if (ch === '}') {
      braceDepth--;
      if (braceDepth < 0) {
        fatal.add('unbalanced-braces');
        break;
      }
    }
  }
  if (braceDepth !== 0) fatal.add('unbalanced-braces');

  const tokens = scanLatexCommandTokens(raw);
  let left = 0;
  let right = 0;
  const envStack: string[] = [];
  let envBroken = false;
  for (let i = 0; i < tokens.length; i++) {
    const cmd = tokens[i];
    if (!KNOWN_LATEX_COMMANDS.has(cmd)) warnings.add(`unknown-command:\\${cmd}`);
    if (cmd === 'left') left++;
    else if (cmd === 'right') right++;
    else if (cmd === 'begin' || cmd === 'end') {
      // Environment name is the next braced group in the source; scan commands list cannot see it,
      // so parse it from raw separately below.
    }
  }
  if (left !== right) fatal.add('unclosed-left-right');

  const envRe = /\\(begin|end)\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = envRe.exec(raw)) !== null) {
    if (match[1] === 'begin') envStack.push(match[2]);
    else if (envStack.at(-1) === match[2]) envStack.pop();
    else {
      envBroken = true;
      break;
    }
  }
  if (envBroken || envStack.length > 0) fatal.add('unclosed-environment');
}

function walkMathAndText(
  blocks: MdBlock[],
  onMath: (raw: string) => void,
  onText: (text: string) => void
): void {
  const walkInline = (nodes: MdInline[]) => {
    for (const node of nodes) {
      if (node.type === 'math') onMath(node.raw);
      else if (node.type === 'text') onText(node.text);
      else if (node.type === 'strong' || node.type === 'em' || node.type === 'del' || node.type === 'link') {
        walkInline(node.children);
      }
    }
  };
  for (const block of blocks) {
    if (block.type === 'math') onMath(block.raw);
    else if (block.type === 'paragraph' || block.type === 'heading') walkInline(block.children);
    else if (block.type === 'blockquote') walkMathAndText(block.blocks, onMath, onText);
    else if (block.type === 'list') {
      for (const item of block.items) {
        walkInline(item.children);
        if (item.blocks) walkMathAndText(item.blocks, onMath, onText);
      }
    } else if (block.type === 'table') {
      for (const h of block.headers) walkInline(h);
      for (const row of block.rows) for (const cell of row) walkInline(cell);
    }
  }
}

function stripFencedAndBlockMath(markdown: string): { text: string; unclosed: boolean } {
  const lines = markdown.split('\n');
  const out: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;
  let blockClose = '';
  let unclosed = false;
  for (const line of lines) {
    if (blockClose) {
      if (line.includes(blockClose)) blockClose = '';
      out.push('');
      continue;
    }
    const fm = line.match(FENCE_RE);
    if (fenceChar) {
      if (fm && fm[1][0] === fenceChar && fm[1].length >= fenceLen && fm[2].trim() === '') fenceChar = '';
      out.push('');
      continue;
    }
    if (fm) {
      fenceChar = fm[1][0];
      fenceLen = fm[1].length;
      out.push('');
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('$$')) {
      if (!trimmed.slice(2).includes('$$')) blockClose = '$$';
      out.push('');
      continue;
    }
    if (trimmed.startsWith('\\[')) {
      if (!trimmed.slice(2).includes('\\]')) blockClose = '\\]';
      out.push('');
      continue;
    }
    out.push(line.replace(/`+[^`]*`+/g, ' '));
  }
  if (blockClose) unclosed = true;
  return { text: out.join('\n'), unclosed };
}

function findInlineMathIssues(text: string): string[] {
  const issues = new Set<string>();
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === '\\' && (text[i + 2] === '(' || text[i + 2] === '[')) {
        const close = text[i + 2] === '(' ? ')' : ']';
        const end = findInlineEscapedMathEnd(text, i + 3, close, true);
        if (end < 0) issues.add('unclosed-math');
        i = end < 0 ? i + 3 : end + 3;
        continue;
      }
      if (next === '(' || next === '[') {
        const close = next === '(' ? ')' : ']';
        const end = findInlineEscapedMathEnd(text, i + 2, close, false);
        if (end < 0) issues.add('unclosed-math');
        i = end < 0 ? i + 2 : end + 2;
        continue;
      }
      if (next && /[A-Za-z]/.test(next)) {
        let j = i + 1;
        while (j < text.length && /[A-Za-z]/.test(text[j])) j++;
        const cmd = text.slice(i + 1, j);
        if (KNOWN_LATEX_COMMANDS.has(cmd)) issues.add(`raw-latex:\\${cmd}`);
        i = j;
        continue;
      }
      i += 2;
      continue;
    }
    if (ch === '$') {
      if (text[i + 1] === '$') {
        const end = findInlineDoubleDollarEnd(text, i + 2);
        if (end < 0) issues.add('unclosed-math');
        i = end < 0 ? i + 2 : end + 2;
        continue;
      }
      const end = findInlineDollarEnd(text, i + 1);
      if (end > i + 1) {
        i = end + 1;
        continue;
      }
      const lineEnd = text.indexOf('\n', i + 1);
      const frag = text.slice(i + 1, lineEnd < 0 ? text.length : lineEnd);
      const initial = frag.match(/^[^\s]+/)?.[0] ?? '';
      const currencyLike = /^\d+(?:[.,]\d+)?[，。；：,.;:!?]*$/.test(initial);
      const mathLike = !currencyLike && (/[A-Za-z\\^_{}]/.test(initial) || /^\d+[A-Za-z]/.test(initial));
      if (mathLike) issues.add('unclosed-math');
      i++;
      continue;
    }
    i++;
  }
  return [...issues];
}

function skipBalancedGroup(src: string, start: number, open: string, close: string): number {
  let i = start;
  let depth = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return src.length;
}

function wrapBareLatexInLine(line: string): string {
  if (!line.includes('\\')) return line;
  let out = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '`') {
      let ticks = 0;
      while (line[i + ticks] === '`') ticks++;
      const close = findClosingBackticks(line, i + ticks, ticks);
      if (close >= 0) {
        out += line.slice(i, close + ticks);
        i = close + ticks;
        continue;
      }
      out += '`'.repeat(ticks);
      i += ticks;
      continue;
    }
    if (ch === '$') {
      if (line[i + 1] === '$') {
        const end = findInlineDoubleDollarEnd(line, i + 2);
        if (end >= 0) {
          out += line.slice(i, end + 2);
          i = end + 2;
          continue;
        }
      } else {
        const end = findInlineDollarEnd(line, i + 1);
        if (end > i + 1) {
          out += line.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
      out += ch;
      i++;
      continue;
    }
    if (ch === '\\') {
      const next = line[i + 1];
      if (next === '(' || next === '[') {
        const closeChar = next === '(' ? ')' : ']';
        const end = findInlineEscapedMathEnd(line, i + 2, closeChar, false);
        if (end > i + 2) {
          out += line.slice(i, end + 2);
          i = end + 2;
          continue;
        }
      }
      if (next === '\\' && (line[i + 2] === '(' || line[i + 2] === '[')) {
        const closeChar = line[i + 2] === '(' ? ')' : ']';
        const end = findInlineEscapedMathEnd(line, i + 3, closeChar, true);
        if (end > i + 3) {
          out += line.slice(i, end + 3);
          i = end + 3;
          continue;
        }
      }
      const cmdMatch = line.slice(i + 1).match(/^[A-Za-z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        let j = i + 1 + cmd.length;
        if (cmd === 'begin') {
          const envMatch = line.slice(j).match(/^\s*\{([^}]+)\}/);
          if (envMatch) {
            const endToken = `\\end{${envMatch[1]}}`;
            const endIdx = line.indexOf(endToken, j);
            if (endIdx >= 0) {
              const stop = endIdx + endToken.length;
              out += '$' + line.slice(i, stop) + '$';
              i = stop;
              continue;
            }
          }
        }
        if (KNOWN_LATEX_COMMANDS.has(cmd) && cmd !== 'begin' && cmd !== 'end') {
          if (line[j] === '*') j++;
          for (;;) {
            if (line[j] === '{') {
              j = skipBalancedGroup(line, j, '{', '}');
              continue;
            }
            if (line[j] === '[') {
              j = skipBalancedGroup(line, j, '[', ']');
              continue;
            }
            if (line[j] === '^' || line[j] === '_') {
              j++;
              if (line[j] === '{') j = skipBalancedGroup(line, j, '{', '}');
              else if (j < line.length) j++;
              continue;
            }
            if (line[j] === "'") {
              while (line[j] === "'") j++;
              continue;
            }
            break;
          }
          out += '$' + line.slice(i, j) + '$';
          i = j;
          continue;
        }
      }
      out += ch;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Normalizes obvious bare LaTeX blocks/delimiters before Markdown + MathML rendering. */
export function normalizeMathMarkdown(markdown: string): string {
  const source = markdown.replace(/＄/g, '$');
  const lines = source.split('\n');
  const out: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;
  let blockClose = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (blockClose) {
      out.push(line);
      if (line.includes(blockClose)) blockClose = '';
      continue;
    }
    const fm = line.match(FENCE_RE);
    if (fenceChar) {
      if (fm && fm[1][0] === fenceChar && fm[1].length >= fenceLen && fm[2].trim() === '') {
        fenceChar = '';
      }
      out.push(line);
      continue;
    }
    if (fm) {
      fenceChar = fm[1][0];
      fenceLen = fm[1].length;
      out.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('$$')) {
      if (!trimmed.slice(2).includes('$$')) blockClose = '$$';
      out.push(line);
      continue;
    }
    if (trimmed.startsWith('\\[')) {
      if (!trimmed.slice(2).includes('\\]')) blockClose = '\\]';
      out.push(line);
      continue;
    }
    if (trimmed.startsWith('\\begin{')) {
      const env = trimmed.match(/^\\begin\{([^}]+)\}/)?.[1];
      if (env) {
        const endToken = `\\end{${env}}`;
        let endIdx = trimmed.includes(endToken) ? i : -1;
        if (endIdx < 0) {
          for (let j = i + 1; j < lines.length; j++) {
            if (lines[j].includes(endToken)) {
              endIdx = j;
              break;
            }
          }
        }
        if (endIdx >= 0) {
          out.push('$$');
          for (let k = i; k <= endIdx; k++) out.push(lines[k]);
          out.push('$$');
          i = endIdx;
          continue;
        }
      }
    }
    const bare = trimmed.match(/^\\([A-Za-z]+)/);
    if (bare && KNOWN_LATEX_COMMANDS.has(bare[1]) && !trimmed.includes('$') && !/[。！？；，]/.test(trimmed)) {
      out.push('$$');
      out.push(trimmed);
      out.push('$$');
      continue;
    }
    out.push(wrapBareLatexInLine(line));
  }
  return out.join('\n');
}

/** Audits math/LaTeX rendering safety and returns locally normalized Markdown. */
export function auditMathMarkdown(markdown: string): MathAuditResult {
  const normalized = normalizeMathMarkdown(markdown);
  const fatal = new Set<string>();
  const warnings = new Set<string>();
  try {
    const blocks = parseMarkdown(normalized);
    walkMathAndText(
      blocks,
      (raw) => auditLatexRaw(raw, fatal, warnings),
      (text) => {
        for (const cmd of scanLatexCommandTokens(text)) {
          if (KNOWN_LATEX_COMMANDS.has(cmd)) fatal.add(`raw-latex:\\${cmd}`);
        }
      }
    );
  } catch {
    fatal.add('parse-error');
  }
  const stripped = stripFencedAndBlockMath(normalized);
  if (stripped.unclosed) fatal.add('unclosed-math');
  for (const issue of findInlineMathIssues(stripped.text)) fatal.add(issue);
  const fatalList = [...fatal];
  const warningList = [...warnings].filter((w) => !fatal.has(w));
  return {
    ok: fatalList.length === 0,
    fatal: fatalList,
    warnings: warningList,
    issues: [...fatalList, ...warningList],
    normalized,
    changed: normalized !== markdown
  };
}
