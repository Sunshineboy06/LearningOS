import { createArticle, getArticle } from './articles';
import { db } from './db';
import { getEnglishErrorProfile, listWritingAttempts } from './english-store';
import { ask, parseResult } from './study-ai';
import { AiError, type PracticePrompt } from './types';
import { abortIfNeeded } from './ai';

type Options = Pick<PracticePrompt,'kind'|'level'>;
const turns = new Map<string,string>();
const compact = (text:string) => text.replace(/\s+/g,'').toLowerCase();

export async function next({kind,level,excludeIds=[]}:Options & {excludeIds?:string[]}) {
  const { pool } = await import('./practice-materials');
  const excluded = new Set(excludeIds);
  const choices = pool.filter(p=>p.kind===kind && p.level===level && !excluded.has(p.id));
  if (!choices.length) throw new Error('本组题目已全部排除，请重置筛选');
  const used = new Set<string>();
  if (kind !== 'passage') {
    for (const attempt of (await listWritingAttempts(kind)).filter(a=>a.level===level).slice(0,40)) {
      used.add(compact(attempt.prompt));
      if (attempt.source) used.add(compact(attempt.source));
    }
  }
  const fresh = choices.filter(p=>!used.has(compact(p.body)) && !used.has(compact(p.title)));
  const available = fresh.length ? fresh : choices;
  const key = kind + level;
  const last = available.findIndex(p=>p.id===turns.get(key));
  const selected = available[(last+1)%available.length];
  turns.set(key,selected.id);
  return {...selected};
}

const instruction = {
  zh_to_en:'提供一段供汉译英练习的原创中文原文，140 至 200 个汉字，不附译文。',
  passage:'提供适合精听和跟读的原创英文短文，150 至 250 个英文单词。',
  cet_writing:'给出明确的英文作文情境和写作任务，不提供范文。'
};

export function validBody(kind:PracticePrompt['kind'],body:string) {
  const han = body.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = body.match(/[a-z]+(?:['’-][a-z]+)*/gi)?.length ?? 0;
  if (kind==='zh_to_en') return han>=140 && han<=200 && words<han/4;
  if (kind==='passage') return words>=150 && words<=250 && !han;
  return words>=8 || han>=12;
}

export async function generate({kind,level,focus,signal}:Options & {focus?:string;signal?:AbortSignal}): Promise<PracticePrompt> {
  abortIfNeeded(signal);
  let topic = focus?.trim();
  if (!topic) {
    const {recurring,byKind} = await getEnglishErrorProfile();
    topic = recurring[0]?.pattern || Object.entries(byKind).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1])[0]?.[0] || '校园生活';
  }
  const task = '设计原创大学英语' + (level==='cet4'?'四级':'六级') + '训练题。' + instruction[kind] +
    '只输出 JSON {"title":"标题","body":"正文"}。';
  for (let i=0;i<2;i++) {
    abortIfNeeded(signal);
    try {
      const {text} = await ask('strong','writing',task + (i?'上次格式、语言或长度有误，请严格按要求重新生成。':''),
        JSON.stringify({focus:topic}),{signal});
      abortIfNeeded(signal);
      const parsed = parseResult<Partial<PracticePrompt>>(text);
      if (typeof parsed?.title === 'string' && parsed.title.trim() && typeof parsed.body === 'string' &&
          validBody(kind,parsed.body)) {
        return {id:crypto.randomUUID(),kind,level,title:parsed.title.trim(),body:parsed.body.trim(),source:'ai'};
      }
    } catch (error) {
      if (!(error instanceof AiError && error.code==='parse')) throw error;
    }
  }
  throw new AiError('parse','连续两次返回的题目格式、语言或长度不合要求，请重试');
}

export async function save(prompt:PracticePrompt) {
  if (prompt.kind!=='passage' || !prompt.id.trim() || !prompt.body.trim()) throw new Error('请选择英文短文');
  const source = 'practice:' + prompt.id;
  return db.transaction('rw',db.articles,db.articleSummaries,db.metadata,async()=>{
    const prior = await db.articleSummaries.filter(a=>a.source===source && !a.deletedAt).first();
    const article = prior && await getArticle(prior.id);
    if (article) return {...article, role:article.roleOverride ?? 'english-reading' as const};
    const saved = await createArticle({title:prompt.title,source,kind:'text',sourceType:'article',
      blocks:prompt.body.trim().split(/\r?\n\s*\r?\n/).map(text=>({type:'p',text}))});
    return {...saved, role:'english-reading' as const};
  });
}
