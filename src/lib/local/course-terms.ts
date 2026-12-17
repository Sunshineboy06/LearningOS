import { db } from '../db';
import { active } from '../study-utils';

// Use confirmed lesson text, never the unconfirmed draft or an AI proposal.
export async function courseTerms(lessonId: string): Promise<string[]> {
  const lesson = await db.lessons.get(lessonId);
  if (!active(lesson)) return [];
  const {spaceId} = lesson;
  const [space, points, lessons] = await Promise.all([
    db.spaces.get(spaceId),
    db.knowledgePoints.where('spaceId').equals(spaceId).toArray(),
    db.lessons.where('spaceId').equals(spaceId).toArray()
  ]);
  if (!active(space)) return [];
  const ranked = new Map<string,{term:string;count:number;recent:number}>();
  function add(raw:string, recent:number) {
    const term = raw.replace(/<\|.*?\|>/g,'').replace(/(\*\*|__|`)(.+?)\1/g,'$2')
      .replace(/\s+#+$/,'').replace(/\s+/g,' ').trim();
    if (!term || term.length>64) return;
    const key = term.toLowerCase();
    const entry = ranked.get(key);
    ranked.set(key, {term:entry?.term ?? term,count:(entry?.count ?? 0)+1,recent:Math.max(entry?.recent ?? 0,recent)});
  }
  add(space.name,0);
  add(lesson.title,0);
  const fixed = new Set(ranked.keys());
  for (const point of points.filter(active)) add(point.name,point.updatedAt);
  for (const row of lessons.filter(active)) {
    const text = (row.notesMarkdown ?? '').replace(/```[\s\S]*?```/g,'');
    for (const match of text.matchAll(/^ {0,3}#{1,6}[ \t]+(.+)$/gm)) add(match[1],row.updatedAt);
    for (const match of text.matchAll(/(\*\*|__)([^\n]{1,64}?)\1/g)) add(match[2],row.updatedAt);
  }
  const others = [...ranked].filter(([key])=>!fixed.has(key)).map(([,item])=>item)
    .sort((a,b)=>b.count-a.count || b.recent-a.recent);
  // Bound the worker message too. The tokenizer enforces the actual token budget.
  return [...Array.from(fixed,key=>ranked.get(key)!.term),...others.map(r=>r.term)].slice(0,48);
}
