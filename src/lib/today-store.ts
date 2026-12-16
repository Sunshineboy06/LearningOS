import { upcoming } from './course-exams';
import { getRevisitInquiries } from './inquiries-store';
import { getLastLearningLocation, validateLastLearningLocation } from './location';
import type { TodayDigest } from './types';
import { active, localDate } from './study-utils';
import { db } from './db';

const DAY = 86_400_000;

export async function getTodayDigest(now = new Date()): Promise<TodayDigest> {
  const location = getLastLearningLocation();
  const lessonId = location?.route.match(/\/lessons\/([^/?#]+)/)?.[1]
    ?? new URLSearchParams(location?.route.split('?')[1] ?? '').get('lesson') ?? undefined;
  const today = localDate(now);
  const [valid, session, revisit, plans, words, cards, pending] = await Promise.all([
    validateLastLearningLocation(location),
    lessonId || location?.articleId ? db.chatSessions.orderBy('updatedAt').reverse()
      .and(s => lessonId ? s.lessonId === lessonId : s.articleId === location?.articleId).first() : undefined,
    getRevisitInquiries(3, now.getTime()),
    upcoming(today, new Date(Date.parse(today) + 21 * DAY).toISOString().slice(0,10)),
    db.words.where('srs.due').belowOrEqual(now.getTime()).count(),
    db.flashcards.where('srs.due').belowOrEqual(now.getTime()).and(active).count(),
    db.lessons.orderBy('updatedAt').reverse().and(l => active(l) && l.status === 'pending').first()
  ]);
  const calm = words + cards ? `有 ${words + cards} 项到期复习` : pending ? `${pending.title}还没整理` : null;
  const upcomingExam = plans[0] ?? null;
  const daysLeft = upcomingExam ? Math.round((Date.parse(upcomingExam.date) - Date.parse(today)) / DAY) : undefined;
  return {
    resume: location && valid.valid ? { location, sessionId: session?.id, lessonId } : null,
    revisit,
    upcomingExam,
    suggestion: upcomingExam && daysLeft !== undefined && daysLeft <= 14
      ? { mode: 'sprint', text: `${upcomingExam.title}还有 ${daysLeft} 天`, daysLeft,
        ...(upcomingExam.id.startsWith('legacy-space:') ? { route:'/spaces/' + upcomingExam.spaceIds[0] }
          : {examPlanId:upcomingExam.id,route:'/exam/' + upcomingExam.id}) }
      : calm ? { mode: 'calm', text: calm } : null
  };
}
