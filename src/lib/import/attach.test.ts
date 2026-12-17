import { it, vi, expect } from 'vitest';
import '../study-fixture';
import { attachArticleOriginal, createArticle, getArticleReadability, listArticles, updateProgress } from '../articles';
import { db } from '../db';

it('checks file type, fills a 60 MB PDF in place and protects existing learning records',async()=>{
  const a = await createArticle({kind:'pdf',title:'讲义',spaceId:'s',pageCount:5,lastPage:3,blocks:[],
    alignedPages:[{page:1,originalText:'one',translatedText:'一',status:'done',updatedAt:1}]});
  await updateProgress(a.id,0.6);
  await db.bilingualTranslations.put({key:'abc',articleId:a.id,scope:'page:1',model:'a',direction:'en-zh',
    sourceText:'one',sourceHash:'test',translatedText:'一',updatedAt:1});
  await expect(attachArticleOriginal(a.id,new File(['text'],'a.txt'))).rejects.toThrow('类型');
  expect(await getArticleReadability(a.id)).toBe('missing-original');
  vi.doMock('./pdf',()=>({extractPdfWithAssets:async(file:File)=>({
    article:{kind:'pdf',blocks:[{type:'p',text:'new page'}],pageCount:2},
    pages:[{page:1,text:'new page'},{page:2,text:'two'}],
    blob:{data:await file.arrayBuffer(),mimeType:'application/pdf',size:file.size}
  })}));
  try {
    const file = new File(['%PDF-'],'new.pdf');
    Object.defineProperty(file, 'size', { value: 60 * 1024 * 1024 });
    const {article,warnings} = await attachArticleOriginal(a.id,file);
    expect(warnings[0]).toMatch(/5.*2/);
    expect(article).toMatchObject({id:a.id,title:a.title,spaceId:'s',alignedPages:a.alignedPages,progress:0.6,
      lastPage:3,pageCount:2,hasBlob:true,blocks:[{text:'new page'}]});
    expect(await db.materialPages.count()).toBe(2);
    expect(await db.bilingualTranslations.get('abc')).toBeTruthy();
    expect(await getArticleReadability(a.id)).toBe('ok');
    await expect(attachArticleOriginal(a.id,file)).rejects.toThrow('已有原件');
    expect(await listArticles()).toHaveLength(1);
  } finally { vi.doUnmock('./pdf'); }
});

it('parses real text without replacing an edited body',async()=>{
  const original = await createArticle({kind:'text',title:'编辑稿',blocks:[{type:'p',text:'手动修订'}]});
  const result = await attachArticleOriginal(original.id,new File(['File source text.'],'old.txt'));
  expect(result.article.blocks).toEqual(original.blocks);
  expect(await db.materialBlobs.get(original.id)).toMatchObject({fileName:'old.txt'});
});
