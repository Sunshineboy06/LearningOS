// Curated English-learning sites for the 发现 tab, modelled on navigation sites such as
// EngLearner but trimmed to what fits a reader: places to find material worth importing, and
// tools for the words and sentences met while reading. Within each group the order is the
// recommendation order for Chinese CET / IELTS / TOEFL learners.

import {
  ENGLISH_PUSH_PRESETS,
  PEOPLE_DAILY_EPAPER_SOURCE,
  isPeopleEpaperUrl,
  type BookshelfSettings,
  type EnglishPushDirection
} from '../lib';

export type SiteLevel = '入门' | '四级' | '六级' | '考研' | '雅思托福';

/** How material from the site gets into Learning OS. */
export type SiteImport = 'link' | 'pdf' | 'none';

export interface Site {
  name: string;
  url: string;
  desc: string;
  levels: SiteLevel[];
  import: SiteImport;
  /** Public RSS/Atom or e-paper URL used by Daily Push when subscribed. */
  feedUrl?: string;
  /** Daily Push exam directions that ship this site as a preset source. */
  pushDirections?: EnglishPushDirection[];
  /** True for the default Chinese e-paper source shipped alongside English feeds. */
  pushDefault?: boolean;
  /** Local homepage screenshot, relative to the app base URL. */
  image?: string;
  /** Usually unreachable from mainland China without a proxy. */
  vpn?: boolean;
  /** Verified representative video for a curated channel, shown under the description. */
  proof?: string;
}

export interface SiteGroup {
  id: string;
  title: string;
  desc: string;
  sites: Site[];
}

export const SITE_LEVELS: SiteLevel[] = ['入门', '四级', '六级', '考研', '雅思托福'];

const DAILY_PUSH_ENGLISH_SITES: Site[] = [
  {
    name: 'China Daily',
    url: 'https://www.chinadaily.com.cn/',
    feedUrl: 'https://www.chinadaily.com.cn/',
    pushDirections: ['cet'],
    desc: '中国日报英文版，讲国内时事、校园与传统文化，四六级翻译和阅读常见表达很多出自这里。',
    levels: ['四级', '六级'],
    import: 'link',
    image: 'sites/china-daily.jpg'
  },
  {
    name: 'Sixth Tone（第六声）',
    url: 'https://www.sixthtone.com/',
    feedUrl: 'https://api.sixthtone.com/cont/output/rssApi',
    pushDirections: ['cet'],
    desc: '聚焦当代中国社会、青年生活与文化观察的英文深度媒体，叙事自然、词汇贴近四六级。',
    levels: ['四级', '六级'],
    import: 'link',
    image: 'sites/sixth-tone.jpg'
  },
  {
    name: 'Beijing Review（北京周报）',
    url: 'https://www.bjreview.com/',
    feedUrl: 'https://www.bjreview.com/',
    pushDirections: ['cet'],
    desc: '老牌中文视角英文新闻周刊，覆盖经济、科技与社会专题，适合积累四六级汉译英表达。',
    levels: ['四级', '六级'],
    import: 'link',
    image: 'sites/beijing-review.jpg'
  },
  {
    name: 'The Conversation',
    url: 'https://theconversation.com/global',
    feedUrl: 'https://theconversation.com/articles.atom',
    pushDirections: ['kaoyan', 'ielts'],
    desc: '大学学者撰写的社科、教育与科技评述，免费无付费墙，论证结构贴近考研与雅思阅读。',
    levels: ['六级', '考研', '雅思托福'],
    import: 'link',
    image: 'sites/the-conversation.jpg'
  },
  {
    name: 'Aeon',
    url: 'https://aeon.co/',
    feedUrl: 'https://aeon.co/feed.rss',
    pushDirections: ['kaoyan', 'ielts'],
    desc: '人文、哲学与科学思想长文，长难句和思辨密度高，适合考研英语与雅思高分精读。',
    levels: ['考研', '雅思托福'],
    import: 'link',
    image: 'sites/aeon.jpg'
  },
  {
    name: 'Psyche',
    url: 'https://psyche.co/',
    feedUrl: 'https://psyche.co/feed.rss',
    pushDirections: ['kaoyan'],
    desc: 'Aeon 姊妹刊，聚焦心理学、认知与生活哲学的短篇随笔，行文紧凑、论点清晰。',
    levels: ['六级', '考研', '雅思托福'],
    import: 'link',
    image: 'sites/psyche.jpg'
  },
  {
    name: 'Quanta Magazine',
    url: 'https://www.quantamagazine.org/',
    feedUrl: 'https://www.quantamagazine.org/feed/',
    pushDirections: ['toefl'],
    desc: '美国西蒙斯基金会旗下的数学、物理、生命科学与计算机科普杂志，适合托福和学术阅读。',
    levels: ['六级', '考研', '雅思托福'],
    import: 'link',
    image: 'sites/quanta-magazine.jpg'
  },
  {
    name: 'Smithsonian Magazine',
    url: 'https://www.smithsonianmag.com/',
    feedUrl: 'https://www.smithsonianmag.com/rss/latest_articles/',
    pushDirections: ['toefl', 'ielts'],
    desc: '史密森学会主办的历史、自然、考古与科学说明文，题材与托福、雅思阅读高度重合。',
    levels: ['六级', '考研', '雅思托福'],
    import: 'link',
    image: 'sites/smithsonian-magazine.jpg'
  },
  {
    name: 'MIT News',
    url: 'https://news.mit.edu/',
    feedUrl: 'https://news.mit.edu/rss/topic/research',
    pushDirections: ['toefl'],
    desc: '麻省理工学院前沿科研新闻，涵盖人工智能、物理、生物与工程，学术词汇扎实。',
    levels: ['六级', '考研', '雅思托福'],
    import: 'link',
    image: 'sites/mit-news.jpg'
  }
];

const PEOPLE_DAILY_SITE: Site = {
  name: '人民日报电子报',
  url: PEOPLE_DAILY_EPAPER_SOURCE,
  feedUrl: PEOPLE_DAILY_EPAPER_SOURCE,
  pushDefault: true,
  desc: '每日自动精选要闻、人文、文化、国际、综合板块并合并为原版 PDF，作为中文深度阅读底稿。',
  levels: ['入门', '四级', '六级', '考研', '雅思托福'],
  import: 'pdf',
  image: 'sites/people-daily.jpg'
};

export const DAILY_PUSH_SITES: Site[] = [...DAILY_PUSH_ENGLISH_SITES, PEOPLE_DAILY_SITE];

export const SITE_GROUPS: SiteGroup[] = [
  {
    id: 'graded',
    title: '分级新闻',
    desc: '同一条新闻按难度改写，适合每天读一篇打底。',
    sites: [
      {
        name: 'Breaking News English',
        url: 'https://breakingnewsenglish.com/',
        desc: '同一条新闻改写成 7 个难度，配音频和大量练习。选 Level 4–6 最接近四六级阅读。',
        levels: ['入门', '四级', '六级'],
        import: 'link',
        image: 'sites/breaking-news-english.jpg'
      },
      {
        name: 'BBC Learning English',
        url: 'https://www.bbc.co.uk/learningenglish/',
        desc: 'BBC 官方英语学习站，可按等级选课，涵盖新闻、视频、6 Minute English 和语法讲解，配文稿与练习。',
        levels: ['入门', '四级', '六级'],
        import: 'none',
        image: 'sites/bbc-learning-english.jpg',
        vpn: true
      },
      {
        name: 'Engoo Daily News',
        url: 'https://engoo.com/app/daily-news',
        desc: '每日更新，文章分级，自带生词表和讨论题，话题比一般分级新闻更贴近生活。',
        levels: ['入门', '四级', '六级'],
        import: 'link',
        image: 'sites/engoo-daily-news.jpg'
      },
      {
        name: 'VOA Learning English',
        url: 'https://learningenglish.voanews.com/',
        desc: '美国之音慢速英语，用约 1500 个核心词改写，每篇有原声朗读和完整文稿。国内可用下方听力组的 21VOA。',
        levels: ['入门', '四级'],
        import: 'link',
        image: 'sites/voa-learning-english.jpg',
        vpn: true
      },
      {
        name: 'English News in Levels',
        url: 'https://englishnewsinlevels.com/',
        desc: '分级新闻，带朗读音频和阅读理解题，读完可以马上自测。',
        levels: ['入门', '四级'],
        import: 'link',
        image: 'sites/english-news-in-levels.jpg'
      },
      {
        name: 'News in Levels',
        url: 'https://www.newsinlevels.com/',
        desc: '一条新闻分三档，篇幅很短并配视频。零基础起步合适，四级以上会觉得太浅。',
        levels: ['入门'],
        import: 'link',
        image: 'sites/news-in-levels.jpg'
      }
    ]
  },
  {
    id: 'outlets',
    title: '外刊原文',
    desc: '写给母语读者的真实文章，覆盖四六级、考研、雅思与托福阅读的优质来源。',
    sites: [
      ...DAILY_PUSH_ENGLISH_SITES,
      {
        name: 'AP News',
        url: 'https://apnews.com/',
        desc: '美联社通稿，写法客观平实，是很多外刊转载的源头，读起来比评论类文章轻松。',
        levels: ['四级', '六级'],
        import: 'link',
        image: 'sites/ap-news.jpg'
      },
      {
        name: 'BBC News',
        url: 'https://www.bbc.com/news',
        desc: '句子规整、篇幅适中的英式新闻，科技和环境栏目适合练长难句。',
        levels: ['六级', '考研', '雅思托福'],
        import: 'link',
        image: 'sites/bbc-news.jpg',
        vpn: true
      },
      {
        name: 'The Guardian',
        url: 'https://www.theguardian.com/international',
        desc: '免费的英国大报，评论和长文观点鲜明，用词更丰富。页面会弹捐助提示，关掉即可。',
        levels: ['六级', '考研', '雅思托福'],
        import: 'link',
        image: 'sites/the-guardian.jpg',
        vpn: true
      },
      {
        name: 'NPR',
        url: 'https://www.npr.org/',
        desc: '美国公共广播，多数报道同时有文字版和音频，可以先读再听。',
        levels: ['六级', '考研', '雅思托福'],
        import: 'link',
        image: 'sites/npr.jpg'
      },
      {
        name: 'Buzzing',
        url: 'https://www.buzzing.cc/',
        desc: '把国外热门新闻和讨论配上中文标题聚合在一起，扫一眼标题再挑感兴趣的读原文。',
        levels: ['六级', '考研', '雅思托福'],
        import: 'none',
        image: 'sites/buzzing.jpg'
      },
      {
        name: 'Longreads',
        url: 'https://longreads.com/',
        desc: '精选长篇非虚构文章，适合周末读一篇完整的故事。',
        levels: ['考研', '雅思托福'],
        import: 'link',
        image: 'sites/longreads.jpg'
      }
    ]
  },
  {
    id: 'vocabulary',
    title: '词汇',
    desc: '查词、辨析和背词。在 Learning OS 里收藏的词，可以到这里看更详细的讲解。',
    sites: [
      {
        name: 'Vocabulary.com',
        url: 'https://www.vocabulary.com/',
        desc: '用大白话讲清一个词的用法和近义区别，自带自适应练习，适合攻克六级以上词汇。',
        levels: ['六级', '雅思托福'],
        import: 'none',
        image: 'sites/vocabulary-com.jpg'
      },
      {
        name: 'Cambridge Dictionary',
        url: 'https://dictionary.cambridge.org/zhs/',
        desc: '英汉双解，释义按难度标了 A1–C2 等级，例句简单，查词首选。',
        levels: ['入门', '四级', '六级', '雅思托福'],
        import: 'none',
        image: 'sites/cambridge-dictionary.jpg'
      },
      {
        name: 'Oxford Learner’s Dictionaries',
        url: 'https://www.oxfordlearnersdictionaries.com/',
        desc: '牛津学习词典，附 Oxford 3000/5000 核心词表，可以按等级查漏补缺。',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none',
        image: 'sites/oxford-learners-dictionaries.jpg'
      },
      {
        name: 'Etymonline',
        url: 'https://www.etymonline.com/',
        desc: '词源词典，讲清一个词从哪来、词根怎么演变，记一个词能顺带记住一串。',
        levels: ['六级', '雅思托福'],
        import: 'none',
        image: 'sites/etymonline.jpg'
      },
      {
        name: 'Fraze.it',
        url: 'https://fraze.it/',
        desc: '输入单词或短语，给出大量新闻里的真实例句，看它常和哪些词搭配。',
        levels: ['六级', '雅思托福'],
        import: 'none',
        image: 'sites/fraze-it.jpg'
      },
      {
        name: 'YouGlish',
        url: 'https://youglish.com/',
        desc: '输入单词或短语，播放真实视频里母语者说它的片段，练发音和语感。',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none',
        image: 'sites/youglish.jpg',
        vpn: true
      }
    ]
  },
  {
    id: 'listening',
    title: '听力',
    desc: '有文稿的音频和视频，听完可以把文稿导入来精读。',
    sites: [
      {
        name: '21VOA',
        url: 'https://www.21voa.com/',
        desc: 'VOA 慢速和常速英语的国内镜像，音频配全文，四级听力的经典材料。',
        levels: ['入门', '四级', '六级'],
        import: 'link',
        image: 'sites/21voa.jpg'
      },
      {
        name: 'Daily Dictation',
        url: 'https://dailydictation.com/',
        desc: '逐句听写练习，听完把整句敲出来，专治「听着都认识、写不出来」。',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none',
        image: 'sites/daily-dictation.jpg'
      },
      {
        name: '6 Minute English',
        url: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
        desc: 'BBC Learning English 的招牌节目，两位主持人聊一个话题六分钟，附文稿和词汇表。',
        levels: ['四级', '六级'],
        import: 'link',
        image: 'sites/6-minute-english.jpg',
        vpn: true
      },
      {
        name: 'TED Talks',
        url: 'https://www.ted.com/talks',
        desc: '各领域演讲，都有英文字幕和文稿，雅思托福口语和听力素材的常用来源。',
        levels: ['六级', '雅思托福'],
        import: 'none',
        image: 'sites/ted-talks.jpg'
      },
      {
        name: 'ELLLO',
        url: 'https://www.elllo.org/',
        desc: '来自不同国家的人的简短对话，能听到各种口音，按难度分级。',
        levels: ['入门', '四级'],
        import: 'none',
        image: 'sites/elllo.jpg'
      }
    ]
  },
  {
    id: 'bilibili',
    title: 'B站英语频道',
    desc: '在 B 站跟着 UP 主学英语：知识讲解、YouTube 搬运合集和 BBC 听力。以下每位 UP 主都至少有一条播放量 10 万+ 的视频（2026-12 核对）。',
    sites: [
      {
        name: '英语兔',
        url: 'https://space.bilibili.com/483162496',
        desc: '从零讲透英语语法、音标和词汇，体系清楚、免费内容多。',
        proof: '代表作《英语语法精讲合集》播放 4721.3 万',
        levels: ['入门', '四级', '六级', '雅思托福'],
        import: 'none'
      },
      {
        name: 'TED官方精选',
        url: 'https://space.bilibili.com/256724889',
        desc: '搬运整理 TED-ED 知识动画，中英字幕，覆盖人文、历史和科普。',
        proof: '《TED-ED 动画全系列（1-142 集）》播放 54.7 万',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none'
      },
      {
        name: '圣诞节南瓜灯',
        url: 'https://space.bilibili.com/319176130',
        desc: '大量 TED-ED 知识动画和 BBC 英语听力合集，适合沉浸式磨耳朵。',
        proof: '《1000 集 TED-ED【中英 CC 字幕】》播放 1248.3 万',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none'
      },
      {
        name: 'YouTube外语大课堂',
        url: 'https://space.bilibili.com/1068407669',
        desc: '搬运整理 BBC 6 Minute English、英文播客和口语素材，带中英字幕。',
        proof: '《BBC六分钟英语 - 6 Minute English - 中英字幕》播放 202.8 万',
        levels: ['入门', '四级', '六级'],
        import: 'none'
      },
      {
        name: '飞岩App',
        url: 'https://space.bilibili.com/238152886',
        desc: '长期整理 BBC Learning English 听力合集，适合逐集精听和磨耳朵。',
        proof: '《【BBC Learning English】【2024全集】6 Minute English》播放 101.2 万',
        levels: ['入门', '四级', '六级'],
        import: 'none'
      },
      {
        name: 'Freedom__00',
        url: 'https://space.bilibili.com/1436003887',
        desc: '搬运 BBC Real Easy English、6 分钟英语等播客，适合入门听力。',
        proof: '《BBC Real Easy English 真正简单的英语 系列播客 2024》播放 16.7 万',
        levels: ['入门', '四级'],
        import: 'none'
      },
      {
        name: 'YouTube口语精选',
        url: 'https://space.bilibili.com/454755309',
        desc: '整理 YouTube 慢速英语播客、TED 演讲精读等口语和听力素材。',
        proof: '《TED演讲/精读合集》播放 27.8 万；《慢速英语播客·精听版》22.3 万',
        levels: ['入门', '四级', '六级'],
        import: 'none'
      },
      {
        name: 'TED光速单词',
        url: 'https://space.bilibili.com/439465191',
        desc: 'TED 科普、每日英语听力和词汇速记合集，适合搭配背单词使用。',
        proof: '《65 集全 单词记忆课｜20000+ 词汇场景分类速记》播放 11.3 万',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none'
      }
    ]
  },
  {
    id: 'writing',
    title: '语法与写作',
    desc: '读到看不懂的句子结构，或者要写作文时来这里。',
    sites: [
      {
        name: 'Write & Improve',
        url: 'https://writeandimprove.com/free',
        desc: '剑桥官方的免费作文批改，指出需要改的句子并给出等级评估。',
        levels: ['四级', '六级', '雅思托福'],
        import: 'none',
        image: 'sites/write-and-improve.jpg'
      },
      {
        name: 'Academic Phrasebank',
        url: 'https://www.phrasebank.manchester.ac.uk/',
        desc: '曼彻斯特大学整理的学术写作常用句式，按「引出话题」「比较」「下结论」等用途分类。',
        levels: ['雅思托福'],
        import: 'none',
        image: 'sites/academic-phrasebank.jpg'
      },
      {
        name: 'Ludwig',
        url: 'https://ludwig.guru/',
        desc: '把自己写的句子放进去，查它在可靠英文来源里是否真有人这么说。',
        levels: ['六级', '雅思托福'],
        import: 'none',
        image: 'sites/ludwig.jpg'
      },
      {
        name: 'ThoughtCo',
        url: 'https://www.thoughtco.com/',
        desc: '百科式讲解文章，英语学习栏目覆盖语法、写作和易混词，适合遇到问题时搜索查阅。',
        levels: ['四级', '六级'],
        import: 'link',
        image: 'sites/thoughtco.jpg'
      },
      {
        name: 'Purdue OWL',
        url: 'https://owl.purdue.edu/owl/',
        desc: '普渡大学写作中心，学术写作、引用格式和标点规范的权威参考。',
        levels: ['六级', '雅思托福'],
        import: 'none',
        image: 'sites/purdue-owl.jpg'
      }
    ]
  },
  {
    id: 'exam',
    title: '真题与学术',
    desc: '历年考试真题，以及免费开放的论文全文。',
    sites: [
      {
        name: '英语真题在线',
        url: 'https://zhenti.burningvocabulary.cn/',
        desc: '在线查看历年四六级、考研英语和专四专八真题，阅读篇目也能导入来精读。',
        levels: ['四级', '六级', '考研'],
        import: 'link',
        image: 'sites/zhenti-online.jpg'
      },
      {
        name: 'arXiv',
        url: 'https://arxiv.org/',
        desc: '物理、计算机、数学等领域的预印本，所有论文免费下载 PDF。',
        levels: ['雅思托福'],
        import: 'pdf',
        image: 'sites/arxiv.jpg'
      },
      {
        name: 'PubMed Central',
        url: 'https://pmc.ncbi.nlm.nih.gov/',
        desc: '生物医学领域的免费全文库，多数文章可下载 PDF。',
        levels: ['雅思托福'],
        import: 'pdf',
        image: 'sites/pmc.jpg'
      }
    ]
  }
];

export const IMPORT_HINT: Record<SiteImport, string> = {
  link: '打开后用小书签导入，导入后可出题练习',
  pdf: '下载 PDF 后导入',
  none: '在原网站使用'
};

function normalizeSourceUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

export function isSiteInPushSources(site: Site, sources: readonly string[]): boolean {
  if (!site.feedUrl) return false;
  if (isPeopleEpaperUrl(site.feedUrl)) {
    return sources.some((src) => isPeopleEpaperUrl(src));
  }
  const target = normalizeSourceUrl(site.feedUrl);
  return sources.some((src) => normalizeSourceUrl(src) === target);
}

export function toggleSitePushSource(
  settings: BookshelfSettings,
  site: Site
): { next: BookshelfSettings; added: boolean } {
  if (!site.feedUrl) return { next: settings, added: false };
  const exists = isSiteInPushSources(site, settings.sources);
  if (exists) {
    const target = normalizeSourceUrl(site.feedUrl);
    const filtered = settings.sources.filter((src) =>
      isPeopleEpaperUrl(site.feedUrl!) ? !isPeopleEpaperUrl(src) : normalizeSourceUrl(src) !== target
    );
    return {
      added: false,
      next: { ...settings, sources: filtered }
    };
  }
  return {
    added: true,
    next: {
      ...settings,
      enabled: true,
      sources: [...settings.sources, site.feedUrl]
    }
  };
}

export function sitePushDirectionLabels(site: Site): string[] {
  const labels = (site.pushDirections ?? []).map((dir) => ENGLISH_PUSH_PRESETS[dir].label);
  if (site.pushDefault) labels.push('中文电子报');
  return labels;
}

export function buildDiscoverGroups(
  level: SiteLevel | null,
  activeDirection?: EnglishPushDirection
): SiteGroup[] {
  const orderedDaily = [...DAILY_PUSH_SITES].sort((a, b) => {
    const aMatch = activeDirection && a.pushDirections?.includes(activeDirection) ? 0 : a.pushDefault ? 1 : 2;
    const bMatch = activeDirection && b.pushDirections?.includes(activeDirection) ? 0 : b.pushDefault ? 1 : 2;
    return aMatch - bMatch;
  });

  const dailyGroup: SiteGroup = {
    id: 'daily-sources',
    title: '今日推送源',
    desc: activeDirection
      ? `整合四六级、考研、托福、雅思全部每日推送源站与人民日报电子报，已将「${ENGLISH_PUSH_PRESETS[activeDirection].label}」方向置顶，可一键加入或移出推送。`
      : '整合四六级、考研、托福、雅思全部每日推送源站与人民日报电子报，支持一键加入今日推送或直接浏览原站。',
    sites: orderedDaily
  };

  return [dailyGroup, ...SITE_GROUPS]
    .map((group) => ({
      ...group,
      sites: level ? group.sites.filter((site) => site.levels.includes(level)) : group.sites
    }))
    .filter((group) => group.sites.length > 0);
}
