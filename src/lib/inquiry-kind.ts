import type { Inquiry, InquiryKind } from './types';

const QUICK_STARTERS = new Set([
  '这段在说什么', '挑几个生词讲讲', '带我做第一题', '这页考什么', '先讲讲考点',
  '这页讲了什么', '帮我出两道题', '随便问问'
]);

const normalize = (text: string) => text.trim().replace(/\s+/g, '').replace(/[?？!！。.,，~～]+$/u, '');

/** Starter buttons and pure drawing/operation commands are not knowledge doubts. */
export function isUtilityPrompt(text: string): boolean {
  const s = normalize(text);
  if (!s) return false;
  if (QUICK_STARTERS.has(s)) return true;
  if (/^(这|那|本|上|下|前|后)?[一]?(段|页|章|篇|节|部分|里)(话|内容|文字)?(主要)?(在)?(说|讲|写)了?什么(意思|内容)?$/.test(s)) {
    return true;
  }
  if (/^(请问|请|帮我|给我|能不能|可以|麻烦|你)?(画|绘制|生成|做|来)(一?[个张幅])?(图|示意图|思维导图|流程图|图表|图片|配图)/.test(s)) {
    return true;
  }
  return /^(请|帮我|给我|能不能|可以|麻烦)?(画一下|画一画|画出来|画个图|画张图|画一幅|画图)/.test(s);
}

export function classifyInquiryKind(text: string): InquiryKind {
  const s = text.trim().replace(/\s+/g, '');
  if (isUtilityPrompt(text)) return 'general';
  if (/为什么|为何|怎么(算|推|证明|理解|求|得|来)|如何(算|推|证明|理解|求)|不懂|不会|没懂|推导|证明|哪里错/.test(s)) return 'knowledge';
  if (/^(你好|您好|嗨|谢谢(你|老师)?|多谢|辛苦了|再见|早上好|晚上好|好的|hi|hello|thanks)(啊|呀|啦)?[!！。~～]*$/i.test(s)
    || /主要学什么|讲什么|是什么课|有哪些章节|课程大纲|介绍一下这门课/.test(s)
    || /^(请问|请|能不能|可以|麻烦|帮我|给我|你|再|先)*(把.{1,35}?)?(总结|概括|翻译|润色|列出|生成(?!函数|元|空间|矩阵|多项式)|出(几|[一二三四五六七八九十\d]+)道题)/.test(s)) return 'general';
  return 'knowledge';
}

export function fillKind(row: Inquiry) {
  if (!row.kind && row.kindSource !== 'user') {
    row.kind = classifyInquiryKind(row.text);
    row.kindSource = 'rule';
  }
}
