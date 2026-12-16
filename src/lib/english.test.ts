import { expect, it, vi } from 'vitest';
import { mockAI } from './study-fixture';
import { saveWord } from './words';
import { reviewWord } from './review';
import { gradeWriting, getWordSkills, recordSkillEvidence, buildSpeakingPrompt, saveSpeakingReview, getEnglishErrorProfile,
  saveExpression, toggleHardSentence, setListeningStage } from './english';
import { db } from './db';
import { checkAnswer } from './exercises';

it('validates issues, groups repeated mistakes and counts actual word usage', async () => {
  for (const word of ['window','teacher']) await saveWord({word, tags:[],collins:0,oxford:false,senses:[],forms:[word, word + 's']},
    {articleId:'a',articleTitle:'Title',sentence:'A window.'});
  const issue = { kind:'grammar', excerpt:'a windows',suggestion:'a window',explanation:'单数' };
  const input = { kind:'cet_writing' as const, level:'cet4' as const, text:'A window and a windows',prompt:'Title' };
  await expect(gradeWriting(input)).rejects.toMatchObject({code:'no-key'});
  mockAI({score:12, issues:[issue,{...issue,excerpt:'not here'}],improved:'A window',expressions:[]});
  expect((await gradeWriting(input)).issues).toHaveLength(1);
  await gradeWriting(input);
  expect((await getEnglishErrorProfile()).recurring[0].count).toBe(2);
  const prompt = await buildSpeakingPrompt({focus:'cet_oral',target:'gemini'});
  expect(prompt).toContain('Gemini Live');
  expect(prompt).toContain('a windows');
  const review = await saveSpeakingReview({prompt,focus:'cet_oral',transcript:'Assistant: teacher\nUser: windows'});
  expect(review.usedWords).toEqual(['window']);
  await reviewWord('window',3);
  await db.exerciseSets.add({id:'set', articleId:'a',source:'words',createdAt:Date.now(),
    exercises:[{id:'1', kind:'gapfill',prompt:'填空', text:'a {{1}}', blanks:[{answer:'window'}]}]});
  await checkAnswer('set','1',['door']);
  expect(await getWordSkills('Window')).toMatchObject({write:{correct:2},speak:{correct:1},read:{correct:1,evidence:2}});
});

it('requires correct answers across days and keeps the expression bank idempotent', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  expect((await getWordSkills('a')).listen.level).toBe('none');
  await recordSkillEvidence('a','listen',false);
  expect((await getWordSkills('a')).listen.level).toBe('seen');
  for (let i=0;i<3;i++) await recordSkillEvidence('a','listen',true);
  expect((await getWordSkills('a')).listen.level).toBe('working');
  clock.mockReturnValue(now + 86400000);
  await recordSkillEvidence('a','listen',true);
  expect((await getWordSkills('a')).listen.level).toBe('solid');
  const a = await saveExpression({text:'Test',source:'manual'});
  expect((await saveExpression({text:' test ',source:'reading'})).id).toBe(a.id);
  await toggleHardSentence('a',2);
  expect(await setListeningStage('a','bilingual')).toMatchObject({hardSentences:[2],completed:['blind','en_sub']});
});