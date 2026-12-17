import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MissingOriginal from './MissingOriginal.svelte';
import CourseExam from './spaces/CourseExam.svelte';
import Guide from './Guide.svelte';

const api = vi.hoisted(() => ({
  getArticleReadability: vi.fn(),
  deleteArticle: vi.fn(),
  attachArticleOriginal: vi.fn(),
  createExamPlan: vi.fn(),
  updateExamPlan: vi.fn(),
  listLessons: vi.fn(async () => []),
  previewSpaceExamMigration: vi.fn(),
  migrateSpaceExamDates: vi.fn()
}));
vi.mock('../lib', () => api);

let app: ReturnType<typeof mount>;
const button = (label: string) => {
  const node = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(label));
  if (!node) throw new Error('找不到按钮 ' + label);
  node.click();
  flushSync();
};
const body = () => document.body.textContent;
const oldExam = { spaceName: '代数', spaceId: 'a', examDate: '2031-03-04' };
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('lo.guide.sprint', '1');
  api.previewSpaceExamMigration.mockResolvedValue([oldExam]);
  api.migrateSpaceExamDates.mockResolvedValue({created:[{}], skipped:[]});
});
afterEach(async () => {
  await unmount(app);
  localStorage.removeItem('lo.guide.sprint');
  localStorage.removeItem('lo.guide.inquiry');
});

function preview() {
  app = mount(CourseExam, {target:document.body, props:{
    name:'代数',spaceId:'a',plans:[],choose:vi.fn()
  }});
  return vi.waitFor(() => expect(body()).toContain('确认迁移'));
}

describe('course migration', () => {
  it('does not migrate on preview or on editing a plan', async () => {
    await preview();
    expect(body()).toContain(oldExam.examDate);
    button('设置考试');
    button('取消');
    expect(api.migrateSpaceExamDates).not.toHaveBeenCalled();
    button('确认迁移');
    await vi.waitFor(() => expect(api.migrateSpaceExamDates).toHaveBeenCalledTimes(1));
  });

  it('requires fresh confirmation if the candidate list changed', async () => {
    await preview();
    api.previewSpaceExamMigration.mockResolvedValue([oldExam, {...oldExam, spaceId:'b',spaceName:'分析'}]);
    button('确认迁移');
    await vi.waitFor(() => expect(body()).toContain('请重新核对'));
    expect(body()).toContain('分析');
    expect(api.migrateSpaceExamDates).not.toHaveBeenCalled();
  });
});

describe('missing original', () => {
  it('cancels without deleting or attaching', () => {
    const onClose = vi.fn();
    app = mount(MissingOriginal, { target:document.body, props:{id:'a',onClose} });
    flushSync();
    button('删除这份空资料');
    button('取消');
    expect(onClose).toHaveBeenCalledWith('cancel');
    expect(api.deleteArticle).not.toHaveBeenCalled();
    expect(api.attachArticleOriginal).not.toHaveBeenCalled();
  });

  it('rechecks readability before trashing an item another tab restored', async () => {
    api.getArticleReadability.mockResolvedValue('ok');
    app = mount(MissingOriginal, { target:document.body, props:{id:'a',onClose:vi.fn()} });
    flushSync();
    button('删除这份空资料');
    button('确认移入回收站');
    await vi.waitFor(() => expect(body()).toContain('已有内容'));
    expect(api.deleteArticle).not.toHaveBeenCalled();
  });
});

it('does not open a first-use tour inside a hidden container (it would lock the page)', async () => {
  const hidden = document.createElement('div');
  hidden.hidden = true;
  document.body.appendChild(hidden);
  app = mount(Guide, {target:hidden,props:{id:'inquiry'}});
  flushSync();
  await new Promise(r => setTimeout(r, 30));
  expect(document.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem('lo.guide.inquiry')).toBeNull();
  // The replay button still works once the user can see it.
  hidden.hidden = false;
  button('怎么用');
  await vi.waitFor(() => expect(body()).toContain('跳过'));
  hidden.remove();
});

it('records only the current tour and allows replay', async () => {
  app = mount(Guide, {target:document.body,props:{id:'inquiry'}});
  await vi.waitFor(() => expect(body()).toContain('跳过'));
  button('跳过');
  expect(localStorage.getItem('lo.guide.inquiry')).toBe('1');
  expect(localStorage.getItem('lo.guide.chat')).toBeNull();
  button('怎么用');
  await vi.waitFor(() => expect(body()).toContain('回看回答'));
});
