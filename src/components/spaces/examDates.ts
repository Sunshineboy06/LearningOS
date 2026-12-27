import { listExamPlans, type ExamPlan, type StudySpace } from '../../lib/light';

export function nearest(plans: ExamPlan[]): ExamPlan | undefined {
  const now = new Date();
  const day = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0,10);
  const sorted = [...plans].sort((a,b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
  return sorted.find(p => p.date >= day) ?? sorted.at(-1);
}

// Only change the display model. Never write the derived date back to a course.
export async function scheduledCourses(courses: StudySpace[]) {
  const plans = await listExamPlans();
  return courses.map(course => {
    const next = nearest(plans.filter(p => p.spaceIds.includes(course.id)));
    return next ? {...course, examDate:next.date} : course;
  });
}
