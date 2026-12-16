import {it, expect} from 'vitest';
import { seedCourses } from './study-fixture';
import {db} from './db';
import { listExamPlansForSpace, createExamPlan, previewSpaceExamMigration, migrateSpaceExamDates } from './exam-plans';
import { generateStudyPlan } from './planner';
import { getTodayDigest } from './today';
import { refreshNotifications } from './notifications';
import { globalSearch } from './search';

it('previews without writes and atomically skips concurrent or existing finals',async()=>{
  await seedCourses('一','二','三');
  for (const id of ['一','二','三']) await db.spaces.update(id,{examDate:'2030-06-10',targetScore:90});
  await db.spaces.update('三',{deletedAt:1});
  await createExamPlan({title:'原有',spaceIds:['二'],date:'2030-06-10'});
  await createExamPlan({title:'小测',spaceIds:['一'],kind:'quiz',date:'2030-06-10'});
  const before = await db.spaces.toArray();
  expect(await previewSpaceExamMigration()).toEqual([{spaceId:'一',spaceName:'一',examDate:'2030-06-10',targetScore:90}]);
  expect(await db.examPlans.count()).toBe(2);
  const results = await Promise.all([migrateSpaceExamDates(),migrateSpaceExamDates()]);
  expect(results.flatMap(r=>r.created)).toMatchObject([{title:'一 期末',kind:'final',spaceIds:['一'],scopeText:'',targetScore:90}]);
  expect((await migrateSpaceExamDates()).created).toHaveLength(0);
  expect(await db.spaces.toArray()).toEqual(before);
  expect(await previewSpaceExamMigration()).toHaveLength(0);
});

it('uses the closest future exam consistently, falls back only without plans',async()=>{
  await seedCourses('s');
  await db.spaces.update('s',{examDate:'2030-06-11'});
  const now = new Date(2030,5,1,10);
  const make = () => generateStudyPlan('s',{useAi:false,startDate:'2030-06-01'});
  expect((await make()).summary).toContain('10 天');
  expect((await getTodayDigest(now)).upcomingExam?.date).toBe('2030-06-11');
  expect(await db.examPlans.count()).toBe(0);
  const add = (title:string,date:string) => createExamPlan({title,date,kind:'quiz',spaceIds:['s']});
  const late = await add('后期','2030-06-09');
  const past = await add('旧题','2000-01-01');
  const near = await add('对角化测验','2030-06-03');
  const removed = await add('已删','2030-06-02');
  await db.examPlans.update(removed.id,{deletedAt:1});
  expect((await listExamPlansForSpace('s')).map(p=>p.id)).toEqual([near.id,late.id,past.id]);
  expect((await make()).summary).toContain('2 天');
  expect((await getTodayDigest(now)).upcomingExam?.id).toBe(near.id);
  expect((await refreshNotifications(+now)).filter(n=>n.type==='exam_upcoming')).toMatchObject([{actionRoute:'#/exam/'+near.id}]);
  expect((await globalSearch({query:'对角化测验',mode:'keyword'})).hits.some(h=>h.id==='space:s')).toBe(true);
});
