/**
 * Detection and best-effort repair for garbled text (mojibake) that can appear in imported
 * titles, AI output or old Markdown files:
 *  - U+FFFD replacement characters and other control bytes;
 *  - UTF-8 bytes decoded as Windows-1252/Latin-1 ("Ã©", "èµæ–™");
 *  - GBK bytes decoded as Latin-1/PDFDocEncoding ("ÎÄµµ" from PDF metadata);
 *  - UTF-8 bytes decoded as GBK ("璧勬枡瀵煎叆").
 *
 * Repair is conservative: it only replaces text when re-decoding yields a clearly more
 * plausible result, so ordinary English, French, math and Chinese text stays untouched.
 */

const COMMON_HANZI = new Set(
  Array.from(
    '的一是了我不人在他有这个上们来到时大地为子中你说生国年着就那和要她出也得里后自以会家可下而过天去能对小多然于心学么之都好看起发当没成只如事把还用第样道想作种开美总从无情己面最女但现前些所同日手又行意动方期它头经长儿回位分爱老因很给名法间斯知世什两次使身者被高已亲其进此话常与活正感见明问力理尔点文几定本公特做外孩相西果走将月十实向声车全信重三机工物气每并别真打太新比才便夫再书部水像眼等体却加电主界门利海受听表德少克代员许先口由死安写性马光白或住难望教命花结乐色更拉东神记处让母父应直字场平报友关放至张认接告入笑内英军候民岁往何度山觉路带万男边风解叫任金快原吃妈变通师立象数四失满战远格士音轻目条呢病始达深完今提求清王化空业思切怎非找片罗钱吗语元喜曾离飞科言干流欢约各即指合反题必该论交终林请医晚制球决传画保读运及则房早院量苦火布品近坐产答星精视五连司巴奇管类未朋且婚台夜青北队久乎越观落尽形影红爸百令周吧识步希亚术留市半热送兴造谈容极随演收首根讲整式取照办强石古华拿计您装似足双妻尼转诉米称丽客南领节衣站黑刻统断福城故历惊脸选包紧争另建维绝树系伤示愿持千史谁准联妇纪基买志静阿诗独复痛消社算义竟确酒需单治卡幸兰念举仅钟怕共毛句息功官待究跟穿室易游程号居考突皮哪费倒价图具刚脑永歌响商礼细专黄块脚味灵改据般破引食仍存众注笔甚某按办宽排环集温团元验积越容随质素研概论微积分矩阵向量线性代数特征值导函数极限连续可定理证明推导步骤结论习题考点梳理期末复习概念公式定义性质方法变换概率统计随机变量分布期望方差协方差相关系数估计假设检验回归模型样本总体参数置信区间显著性水平离散密度数字正态二项泊松均匀指数等级映射空间基底秩方程组不等式约束目标最优解极值曲线曲面方向导数梯度散度旋度积分变换级数收敛发散边界初始条件通解特解齐次非齐次线性相关无关正交投影范数内积外积行列式伴随逆转置对称正定负定二次型标准形契约函数变量常量符号集合元素区间邻域极限无穷小等价无穷大中值定理洛必达泰勒展开麦克劳林傅里叶拉普拉斯变换微分方程偏导数全微分重积分曲线积分曲面积分格林公式高斯公式斯托克斯热学力学电磁学光学量子原子分子细胞遗传生态进化植物动物微生物免疫神经内分泌激素代谢酶蛋白核酸基因转录翻译复制突变选择适应种群群落生态系统能量流动物质循环稳态调节反射弧动作电位突触受体信号转导通路炎症肿瘤感染免疫应答疫苗接种抗生素耐药性临床诊断治疗预后病理生理药理剂量浓度半衰期生物利用度安慰剂对照试验随机双盲样本量统计效能敏感性特异性阳性预测值阴性预测值似然比比值比相对危险度绝对风险归因风险生存分析方差分析非参数检验多重比较协变量混杂偏倚选择信息失访意向性分析'
  )
);

const CP1252_REVERSE = new Map<string, number>([
  ['\u20AC', 0x80], ['\u201A', 0x82], ['\u0192', 0x83], ['\u201E', 0x84], ['\u2026', 0x85],
  ['\u2020', 0x86], ['\u2021', 0x87], ['\u02C6', 0x88], ['\u2030', 0x89], ['\u0160', 0x8A],
  ['\u2039', 0x8B], ['\u0152', 0x8C], ['\u017D', 0x8E], ['\u2018', 0x91], ['\u2019', 0x92],
  ['\u201C', 0x93], ['\u201D', 0x94], ['\u2022', 0x95], ['\u2013', 0x96], ['\u2014', 0x97],
  ['\u02DC', 0x98], ['\u2122', 0x99], ['\u0161', 0x9A], ['\u203A', 0x9B], ['\u0153', 0x9C],
  ['\u017E', 0x9E], ['\u0178', 0x9F],
  // PDFDocEncoding maps a few bytes differently from Windows-1252; these are common in
  // PDF metadata which was written with GBK bytes.
  ['\u2022', 0x80], ['\u2020', 0x81], ['\u2021', 0x82], ['\u2026', 0x83], ['\u2014', 0x84],
  ['\u2013', 0x85], ['\u0192', 0x86], ['\u2044', 0x87], ['\u2039', 0x88], ['\u203A', 0x89],
  ['\u2212', 0x8A], ['\u2030', 0x8B], ['\u201E', 0x8C], ['\u201C', 0x8D], ['\u201D', 0x8E],
  ['\u2018', 0x8F], ['\u2019', 0x90], ['\u201A', 0x91], ['\u2122', 0x92], ['\uFB01', 0x93],
  ['\uFB02', 0x94], ['\u0141', 0x95], ['\u0152', 0x96], ['\u0160', 0x97], ['\u0178', 0x98],
  ['\u017D', 0x99], ['\u0131', 0x9A], ['\u0142', 0x9B], ['\u0153', 0x9C], ['\u0161', 0x9D],
  ['\u017E', 0x9E], ['\uFFFD', 0x9F]
]);

const MOJIBAKE_MARKER = /[锛銆鈥锟]|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF]|â€|ðŸ|ï¿½|ï»¿/;
const CONTROL_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

let gbkReverse: Map<string, [number, number]> | null = null;

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isCjk(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

function textQuality(text: string): number {
  let score = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0xfffd || (code < 32 && ch !== '\t' && ch !== '\n' && ch !== '\r') || (code >= 0x7f && code <= 0x9f)) {
      score -= 6;
    } else if (isCjk(code)) {
      score += COMMON_HANZI.has(ch) ? 3 : 1;
    } else if (code >= 0xc0 && code <= 0xff) {
      if ('éèêëàâäáíìîïóòôöúùûüñçÉÈÊËÀÂÄÁÍÌÎÏÓÒÔÖÚÙÛÜÑÇßøåæœØÅÆŒ'.includes(ch)) score += 0.2;
      else score -= 1.2;
    } else if (CP1252_REVERSE.has(ch)) {
      score -= 1.2;
    } else if (MOJIBAKE_MARKER.test(ch)) {
      score -= 2;
    } else if (/[A-Za-z0-9]/.test(ch)) {
      score += 0.5;
    } else if (/[\s.,;:!?'"()[\]{}\-–—…·、。，；：！？（）《》【】%+/\\$|<>*=^_~`@#&]/.test(ch)) {
      score += 0.2;
    } else {
      score -= 0.4;
    }
  }
  return score;
}

function looksLikeMojibakeSignature(text: string): boolean {
  if (text.includes('\uFFFD') || CONTROL_CHAR.test(text) || hasLoneSurrogate(text)) return true;
  return MOJIBAKE_MARKER.test(text);
}

function latinBytes(text: string): Uint8Array | null {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0xff) {
      bytes.push(code);
    } else {
      const mapped = CP1252_REVERSE.get(ch);
      if (mapped === undefined) return null;
      bytes.push(mapped);
    }
  }
  return Uint8Array.from(bytes);
}

function tryDecodeBytes(bytes: Uint8Array, encoding: string): string | null {
  try {
    const decoded = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (!decoded || decoded.includes('\uFFFD')) return null;
    return decoded;
  } catch {
    return null;
  }
}

function tryLatinRepair(text: string): string[] {
  // Only apply to strings whose non-ASCII characters are all Latin-1/CP1252 glyphs.
  if (/[\u2e80-\u9fff\uac00-\ud7af]/.test(text)) return [];
  const bytes = latinBytes(text);
  if (!bytes) return [];
  let hasHigh = false;
  for (const b of bytes) if (b >= 0x80) { hasHigh = true; break; }
  if (!hasHigh) return [];
  const hasMarker = MOJIBAKE_MARKER.test(text);
  const denseHighBytes = hasDenseLatinMojibake(text);
  const candidates: string[] = [];
  for (const encoding of ['utf-8', 'gbk']) {
    // A lone smart quote in English (’ → CP1252 0x92) plus the next ASCII letter can form a
    // valid GBK pair; only try GBK when the text is actually dense with high bytes.
    if (encoding === 'gbk' && !hasMarker && !denseHighBytes) continue;
    const decoded = tryDecodeBytes(bytes, encoding);
    if (!decoded || decoded === text) continue;
    // Only accept results that recovered CJK content or removed an obvious mojibake marker.
    if (!hasMarker && ![...decoded].some((ch) => isCjk(ch.codePointAt(0) ?? 0))) continue;
    candidates.push(decoded);
  }
  return candidates;
}

function gbkMap(): Map<string, [number, number]> {
  if (gbkReverse) return gbkReverse;
  gbkReverse = new Map();
  const decoder = new TextDecoder('gbk');
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if (trail === 0x7f) continue;
      const ch = decoder.decode(Uint8Array.of(lead, trail));
      if (ch.length === 1 && ch !== '\uFFFD' && !gbkReverse.has(ch)) {
        gbkReverse.set(ch, [lead, trail]);
      }
    }
  }
  return gbkReverse;
}

function encodeGbk(text: string): Uint8Array | null {
  const map = gbkMap();
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x7f) {
      out.push(code);
      continue;
    }
    const pair = map.get(ch);
    if (!pair) return null;
    out.push(pair[0], pair[1]);
  }
  return Uint8Array.from(out);
}

function tryGbkUtf8Repair(text: string): string | null {
  let cjk = 0;
  let common = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (isCjk(code)) {
      cjk += 1;
      if (COMMON_HANZI.has(ch)) common += 1;
    }
  }
  if (cjk < 2 || common / cjk >= 0.35) return null;
  const bytes = encodeGbk(text);
  if (!bytes || bytes.length === 0) return null;
  const decoded = tryDecodeBytes(bytes, 'utf-8');
  if (!decoded || decoded === text) return null;
  const before = textQuality(text);
  const after = textQuality(decoded);
  if (after <= before + 1) return null;
  // Require the recovered text to contain actual CJK or common punctuation, not control glyphs.
  if (CONTROL_CHAR.test(decoded)) return null;
  return decoded;
}

function looksLikeRecoverableGbkMojibake(text: string): boolean {
  let cjk = 0;
  let common = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (isCjk(code)) {
      cjk += 1;
      if (COMMON_HANZI.has(ch)) common += 1;
    }
  }
  if (cjk < 6 || common / cjk >= 0.35) return false;
  return tryGbkUtf8Repair(text) !== null;
}

function hasDenseLatinMojibake(segment: string): boolean {
  if (/[\u2e80-\u9fff\uac00-\ud7af]/.test(segment)) return false;
  let high = 0;
  let visible = 0;
  for (const ch of segment) {
    if (/\s/.test(ch)) continue;
    visible += 1;
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x80 && code <= 0xff) || CP1252_REVERSE.has(ch)) high += 1;
  }
  return high >= 3 && high / visible >= 0.5;
}

function repairSuspiciousSegment(segment: string): string | null {
  if (!looksLikeMojibakeSignature(segment) && !looksLikeRecoverableGbkMojibake(segment) && !hasDenseLatinMojibake(segment)) return null;
  let best = segment;
  let bestScore = textQuality(segment);
  for (const candidate of tryLatinRepair(segment)) {
    const score = textQuality(candidate);
    if (score > bestScore + 0.5 && score > textQuality(segment)) {
      best = candidate;
      bestScore = score;
    }
  }
  if (!best.includes('\uFFFD')) {
    const gbk = tryGbkUtf8Repair(best);
    if (gbk && textQuality(gbk) > textQuality(segment) + 0.5) best = gbk;
  }
  return best !== segment ? best : null;
}

export interface GarbleCheck {
  /** Whether the input was detected as garbled/mojibake before repair. */
  garbled: boolean;
  /** Best-effort repaired text (equal to input when nothing could be repaired). */
  text: string;
  /** Whether repair changed the text. */
  repaired: boolean;
  /** Whether suspicious characters still remain after repair. */
  remaining: boolean;
  /** Short machine-readable reasons for the detection. */
  reasons: string[];
}

/**
 * Detect and repair garbled text. The result keeps the input unchanged when no confident
 * repair is possible; callers can inspect `remaining` to decide whether to warn the user.
 */
export function repairGarbledText(input: string): GarbleCheck {
  const original = input ?? '';
  if (!original) return { garbled: false, text: original, repaired: false, remaining: false, reasons: [] };
  const reasons: string[] = [];
  if (original.includes('\uFFFD')) reasons.push('replacement');
  if (CONTROL_CHAR.test(original)) reasons.push('control');
  if (hasLoneSurrogate(original)) reasons.push('surrogate');
  if (MOJIBAKE_MARKER.test(original)) reasons.push('marker');

  let best = original;
  let bestScore = textQuality(original);
  const consider = (candidate: string | null, reason: string) => {
    if (!candidate || candidate === best) return;
    const score = textQuality(candidate);
    if (score > bestScore + 0.5) {
      best = candidate;
      bestScore = score;
      reasons.push(reason);
    }
  };

  const latinCandidates = tryLatinRepair(original);
  for (const candidate of latinCandidates) {
    consider(candidate, 'legacy-encoded');
  }

  if (!best.includes('\uFFFD')) {
    const gbkCandidate = tryGbkUtf8Repair(best);
    consider(gbkCandidate, 'utf8-as-gbk');
  }

  // Mixed files (normal Chinese lines next to garbled lines in another encoding): repair line by line.
  if (!best.includes('\uFFFD') && best.includes('\n')) {
    const lines = best.split('\n');
    let lineChanged = false;
    const fixedLines = lines.map((line) => {
      const fixed = repairSuspiciousSegment(line);
      if (fixed && fixed !== line) {
        lineChanged = true;
        return fixed;
      }
      return line;
    });
    if (lineChanged) {
      const joined = fixedLines.join('\n');
      const score = textQuality(joined);
      if (score > bestScore + 0.5) {
        best = joined;
        bestScore = score;
        reasons.push('line-repair');
      }
    }
  }

  const garbled = reasons.length > 0 || best !== original;
  if (garbled && reasons.length === 0) reasons.push('repaired');
  const remaining =
    best.includes('\uFFFD') ||
    CONTROL_CHAR.test(best) ||
    hasLoneSurrogate(best) ||
    MOJIBAKE_MARKER.test(best) ||
    looksLikeRecoverableGbkMojibake(best);
  return {
    garbled,
    text: best,
    repaired: best !== original,
    remaining,
    reasons
  };
}

/** Quick boolean check used where only a yes/no answer is needed. */
export function isGarbledText(text: string): boolean {
  const result = repairGarbledText(text);
  return result.garbled || result.remaining;
}

/**
 * Pick a clean title for an imported item. Each candidate is repaired when possible; titles
 * that still contain replacement characters or obvious mojibake are skipped in favour of the
 * next candidate / fallback.
 */
export function cleanImportedTitle(candidates: Array<string | null | undefined>, fallback: string): string {
  const clean = (raw: string | null | undefined): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) return null;
    const check = repairGarbledText(trimmed);
    if (check.remaining) return null;
    return check.text.trim() || null;
  };
  for (const candidate of candidates) {
    const picked = clean(candidate);
    if (picked) return picked;
  }
  return clean(fallback) ?? '未命名资料';
}
