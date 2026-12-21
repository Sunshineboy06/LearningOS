import { it, expect, vi } from 'vitest'
import {readFile} from 'node:fs/promises'
import {seedCourses} from '../../../src/lib/study-fixture'
import {importFile} from '../../../src/lib/import'
import {createExamPlan, attachExamMaterial, collectExamScope} from '../../../src/lib/exam-plans'
import {getArticleBlob} from '../../../src/lib/articles'
import {retrieveCompanionEvidence} from '../../../src/lib/evidence'
vi.mock('pdfjs-dist', async () => import('pdfjs-dist/legacy/build/pdf.mjs'))
it('A08 parses real bundled PDF bytes then attaches and retrieves them',async()=>{
 vi.stubGlobal('pdfjsWorker',await import('pdfjs-dist/legacy/build/pdf.worker.mjs'))
 await seedCourses('audit')
 const p=await createExamPlan({title:'PDF audit',spaceIds:['audit'],date:'2099-01-01'})
 expect((await collectExamScope(p.id)).materials).toHaveLength(0)
 const bytes=await readFile('public/samples/learning-os-sample.pdf')
 const article=await importFile(new File([new Uint8Array(bytes)],'audit.pdf',{type:'application/pdf'}),{spaceId:'audit'})
 expect(article.pageCount).toBe(3)
 expect((await getArticleBlob(article.id))?.data.byteLength).toBe(bytes.length)
 await attachExamMaterial(p.id,article.id)
 const hits=await retrieveCompanionEvidence('memory',{examPlanId:p.id})
 expect(hits.some(h=>h.articleId===article.id && /memory/i.test(h.excerpt))).toBe(true)
},20000)
