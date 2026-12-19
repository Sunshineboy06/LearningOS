// In-app release notes and contact details. Keep this file in sync with package.json and
// src-tauri/tauri.conf.json when a new version is released.
export const APP_VERSION = '319.0.2';
export const FEEDBACK_EMAIL = 'tianhu060830@gmail.com';
export const FEEDBACK_GITHUB = 'https://github.com/Sunshineboy06/LearningOS/issues';
export const OFFICIAL_SITE = 'https://learningos2026.xyz';
export const ICP_FILING = '赣ICP备2026025570号-1';
export const ICP_URL = 'https://beian.miit.gov.cn/';
export const PSB_FILING = '皖公网安备34019102001581号';
export const PSB_URL = 'https://beian.mps.gov.cn/#/query/webSearch?code=34019102001581';
export const WHATS_NEW_KEY = 'lo.whatsNewSeen';

export interface ReleaseNote {
  version: string;
  date: string;
  title: string;
  items: string[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '319.0.2',
    date: '2026-12-18',
    title: '阅读体验与细节修复',
    items: [
      '开场动画恢复自动播放；首次引导在开场动画结束后再出现。',
      '适配不同屏幕缩放：桌面窗口超出可用区域时自动缩小并居中，设置里可调界面缩放。',
      '词库改为按形近词组团展示，并支持输入页码一键跳转。',
      '备考新建考试后的空状态补上导入资料、划定范围和开始复习入口。',
      '设置新增「关于」与更新说明，内置反馈邮箱与 GitHub 反馈入口。',
      '英语顶部导航放大「读 / 词 / 练」，「书架 / 发现」切换更醒目。',
      '服务商、模型与思考方式选择改用统一的圆角菜单，不再使用原始下拉列表。',
      '回收站提升为设置单独分区，并在命令面板与设置顶部可直接进入。',
      '网页导入支持桌面版直接输入网址读取网页、PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown 链接，旧浏览器版继续使用书签导入并补充说明。',
      '阅读器左侧悬浮栏收起/展开不再挤压正文和 PDF；进入阅读时悬浮窗默认展开，滑动阅读后统一收齐，左侧与右上收起状态同步；PDF 改为玻璃滑块滚动。',
      '问答栏支持引用 AI 回答并在输入框继续追问；选中回答文字可新开深究子窗口（左侧阅读、中间主问答、右侧子窗口三分屏），返回后选中文字保留标记，点击标记或「已深究」条目可重新打开已用子窗口；子窗口只引用选中片段，不再自动发送内置提示词，由你继续提问。',
      '登录内置模型账号后，每天首次打开应用会自动签到领取积分（WorkBuddy、Trae、CodeArts；企业账号除外），账号卡片也会同步显示签到结果。',
      '深色模式改为近黑夜色（#0f1419）背景、深灰面板与天青强调色（#7dd3fc），并优化深色模式下的页面显示。',
      '桌面版支持 Ctrl + 鼠标滚轮在 80%–150% 之间连续无级缩放界面；设置中的界面缩放改为连续滑块与百分比显示，不再限定固定档位。',
      '所有带语音输入的输入框（边读边问、子窗口、伴学问答、英语写作/口语、知识笔记、回忆练习）支持 Ctrl+V 直接开始/结束本机语音转文字（Ctrl+Shift+V 仍为普通粘贴）。',
      '问答栏上下文达到当前模型上下文窗口的 50% 时，会自动把较早对话压缩成摘要继续回答，并在顶部提示；本地聊天记录不会被删除。',
      '去掉阅读页右侧多余留白和常驻的 PDF 底部提示，改为进入阅读时短暂提醒。',
      '边读边问、伴学问答与写作等输入框加入本机语音转文字（需安装本地语音转写功能包）。'
    ]
  },
  {
    version: '319.0.1',
    date: '2026-12-18',
    title: '第一版正式版',
    items: [
      '英语阅读与大学课程两条主线、足迹与备考。',
      '桌面自动更新与官网下载。'
    ]
  }
];
