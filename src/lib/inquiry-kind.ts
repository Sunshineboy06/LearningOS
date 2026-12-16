import type { Inquiry, InquiryKind } from './types';

export function classifyInquiryKind(text: string): InquiryKind {
  const s = text.trim().replace(/\s+/g, '');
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
