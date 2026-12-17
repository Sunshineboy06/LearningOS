import { db } from '../db';
import { active, sha256Hex } from '../study-utils';
import { loadRetrievalChunks } from '../chat-store';
import { splitParagraphs } from '../evidence';

export type Passage = { group:string; target:string; text:string; doc?:string; page?:number };
export const tables = ['lessons','lessonAssets','inquiries','knowledgeNotes','articles','articleSummaries','materialPages'];
export function groupOf(table:string,key:unknown,row:{lessonId?:string}) {
  if (table==='lessons' || table==='lessonAssets') return 'lesson:'+(row.lessonId ?? key);
  if (table==='inquiries') return 'inquiry:'+key;
  if (table==='knowledgeNotes') return 'note:'+key;
  return 'article:'+(Array.isArray(key)?key[0]:key);
}

export async function groups() {
  const ids:string[]=[];
  for (const name of ['lessons','inquiries','knowledgeNotes','articleSummaries']) {
    for (const key of await db.table(name).toCollection().primaryKeys()) ids.push(groupOf(name,key,{}));
  }
  return ids;
}

export async function passages(group:string) {
  const id=group.slice(group.indexOf(':')+1);
  const out:Passage[]=[];
  function add(text?:string,doc?:string) {
    for (const part of splitParagraphs(text ?? '')) out.push({group,target:group,doc,text:part});
  }
  if (group.startsWith('lesson:')) {
    const row=await db.lessons.get(id);
    if (active(row)) {
      add(row.notesMarkdown,'n:'+id);
      for (const a of await db.lessonAssets.where('lessonId').equals(id).toArray()) {
        if (!active(a)) continue;
        if (a.kind==='board' || a.kind==='photo') add(a.recognizedMarkdown || a.text,'a:'+a.id);
        if (a.kind==='transcript') add(a.text,'a:'+a.id);
      }
    }
  } else if (group.startsWith('inquiry:')) {
    const row=await db.inquiries.get(id);
    if (active(row)) add(row.text);
  } else if (group.startsWith('note:')) {
    const row=await db.knowledgeNotes.get(id);
    if (active(row)) add([row.title,row.markdown].filter(Boolean).join('\n'));
  } else if (active(await db.articleSummaries.get(id))) {
    for (const c of await loadRetrievalChunks(id)) {
      out.push({group,target:group,text:c.text,page:c.page,doc:`m:${id}:${c.page ?? c.blockIndex ?? 0}`});
    }
  }
  return Promise.all(out.map(async p=>{
    const bytes=new TextEncoder().encode(JSON.stringify([p.group,p.doc,p.text]));
    return {...p,id:'e5:'+await sha256Hex(bytes.buffer)};
  }));
}
