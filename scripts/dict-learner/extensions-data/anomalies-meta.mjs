// Structured anomaly notes for dictionary & wordbook edge cases identified in anomalies-trace.

export const ANOMALIES_META = {
  wil: {
    kind: 'fragment',
    note: '六级高频词表源数据中 “wil” 的真题例句实为 “…less willing to pay…”，系上游词形切分将 willing 误截断为 wil；词典中 wil 原指汽车防甩鞭伤安全装置缩写。不删除词书主键以保护学习记录，也不编造音标。',
    suggestedHeadword: 'willing'
  },
  mis: {
    kind: 'fragment',
    note: '六级高频词表源数据中 “mis” 的真题例句实为 “I missed having unique…”，系上游将 missed 误切为 mis；小写词键回退命中了缩写词条 MIS（管理信息系统）。学习例句语境时请参考 miss。',
    suggestedHeadword: 'miss'
  },
  MIS: {
    kind: 'abbreviation',
    note: 'MIS 本身为“管理信息系统”缩写；在《六级真题高频词》词书中，小写键 mis 源于上游把 coming/missed 类词中的 missed 误切分为 mis，建议结合 miss 理解。',
    suggestedHeadword: 'miss'
  },
  com: {
    kind: 'fragment',
    note: '六级高频词表源数据中 “com” 的真题例句实为 “Digital humans are coming to a screen…”，系上游将 coming 误切为 com；小写键回退命中了域名后缀 COM。学习该真题语境请参考 come。',
    suggestedHeadword: 'come'
  },
  COM: {
    kind: 'abbreviation',
    note: 'COM 本身为商业域名后缀 .com；在《六级真题高频词》词书中，小写键 com 源于上游将 coming 误切分为 com，建议结合 come 学习。',
    suggestedHeadword: 'come'
  },
  cal: {
    kind: 'fragment',
    note: '六级高频词表源数据中 “cal” 的真题例句实为 “…calling for participating doctors…”，系上游将 calling 误切为 cal；小写键回退命中了缩写 CAL（计算机辅助学习）。学习该真题语境请参考 call。',
    suggestedHeadword: 'call'
  },
  CAL: {
    kind: 'abbreviation',
    note: 'CAL 本身为“计算机辅助学习”缩写；在《六级真题高频词》词书中，小写键 cal 源于上游将 calling 误切分为 cal，建议结合 call 学习。',
    suggestedHeadword: 'call'
  },
  pre: {
    kind: 'prefix',
    note: 'pre- 是常用构词前缀（“在……之前，预先”），非独立实词；常见高频派生词包括 preview、prepare、prevent、predict 等。',
    suggestedHeadword: 'prepare'
  },
  reservior: {
    kind: 'misspelling',
    note: 'reservior 是 reservoir（水库，贮藏处）的常见拼写错误；保留该词条以便拼写容错查词，不编造音标，请以标准拼写 reservoir 为准。',
    suggestedHeadword: 'reservoir'
  },
  Polish: {
    kind: 'case-collision',
    note: '注意大小写区分：小写 polish（ˈpɒlɪʃ）为常用动词/名词“擦亮，润色”；大写 Polish（ˈpəʊlɪʃ）为“波兰的，波兰人，波兰语”。'
  },
  Pole: {
    kind: 'case-collision',
    note: '注意大小写区分：小写 pole 意为“极点，磁极，电极；杆，柱”；仅首字母大写 Pole 时表示“波兰人”。'
  },
  China: {
    kind: 'case-collision',
    note: '注意大小写区分：大写 China 指“中国”；小写 china 指“瓷器”。'
  },
  AM: {
    kind: 'case-collision',
    note: '注意区分：小写 am 为 be 动词第一人称单数现在式；缩写 a.m. / AM 指“上午”或“调幅（Amplitude Modulation）”。'
  }
};
