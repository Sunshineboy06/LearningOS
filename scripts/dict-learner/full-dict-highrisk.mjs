// High-risk full-dictionary entries (outside or crossing the 10,180 wordbook list)
// identified by full-corpus structural & frequency audit (58,226 entries).
// Note: we deliberately DO NOT fabricate IPAs for misspellings (reservior) or fragments (wil).

export const fullDictPhoneticOverrides = {
  AI: 'ˌeɪˈaɪ',
  associated: 'əˈsəʊʃieɪtɪd',
  additionally: 'əˈdɪʃənəli'
};

export const fullDictDefinitions = {
  AI: [['n.', '人工智能（Artificial Intelligence）'], '[计] 附加信息；人工智能'],
  computing: [['n.', '计算；计算机技术，信息处理'], ['v.', '计算，估算（compute 的现在分词）']],
  associated: [['adj.', '关联的，相关的，联合的'], ['v.', '联系，联想，交往（associate 的过去式和过去分词）']],
  Palestinian: [['adj.', '巴勒斯坦的，巴勒斯坦人的'], ['n.', '巴勒斯坦人']],
  Robert: [['n.', '罗伯特（男子名）']],
  mhm: [['interj.', '嗯，哦（表示同意或在听对方说话）']],
  PP: [['abbr.', '过去分词（past participle）；邮政包裹（parcel post）'], '[计] 并行打印；打印位置'],
  reservior: [['n.', '水库，蓄水池，贮藏处（常见误拼，标准拼写为 reservoir）']]
};
