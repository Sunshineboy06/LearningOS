import { plannerChanged } from './events';

export type {
  CreateStudyTaskInput,
  UpdateStudyTaskPatch,
  WeekCalendar,
  GenerateStudyPlanOptions,
  GenerateStudyPlanResult
} from './planner-store';

export const onPlannerChanged = plannerChanged.subscribe;

export function formatLocalDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseIsoDate(dateStr: string): Date {
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new Error(`无效日期格式：${dateStr}，应为 YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    throw new Error(`无效日历日期：${dateStr}`);
  }
  parsed.setHours(0, 0, 0, 0);
  return parsed;
}

export function addDaysToDateStr(dateStr: string, offsetDays: number): string {
  const base = parseIsoDate(dateStr);
  base.setDate(base.getDate() + offsetDays);
  return formatLocalDate(base);
}

type Store = typeof import('./planner-store');
const load = () => import('./planner-store');

export const listStudyTasks: Store['listStudyTasks'] = async (...args) =>
  (await load()).listStudyTasks(...args);

export const listWeekCalendar: Store['listWeekCalendar'] = async (...args) =>
  (await load()).listWeekCalendar(...args);

export const createStudyTask: Store['createStudyTask'] = async (...args) =>
  (await load()).createStudyTask(...args);

export const updateStudyTask: Store['updateStudyTask'] = async (...args) =>
  (await load()).updateStudyTask(...args);

export const moveTaskToDate: Store['moveTaskToDate'] = async (...args) =>
  (await load()).moveTaskToDate(...args);

export const setTaskStatus: Store['setTaskStatus'] = async (...args) =>
  (await load()).setTaskStatus(...args);

export const deleteStudyTask: Store['deleteStudyTask'] = async (...args) =>
  (await load()).deleteStudyTask(...args);

export const generateStudyPlan: Store['generateStudyPlan'] = async (...args) =>
  (await load()).generateStudyPlan(...args);
