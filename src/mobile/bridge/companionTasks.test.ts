import { describe, expect, it, vi } from 'vitest';
import {
  buildCompanionTaskCancelRequest,
  buildCompanionTaskCreateRequest,
  buildCompanionTaskFetchRequest,
  createCompanionTask,
  shouldDelegateToDesktop,
  waitForCompanionTask
} from './companionTasks';

const CONFIG = {
  serverId: 'srv-1',
  serverName: '书房电脑',
  deviceId: 'dev-1',
  deviceName: 'Android 手机',
  platform: 'android-phone',
  deviceToken: 'lo_dev_abc',
  endpoints: [{ kind: 'lan', url: 'http://192.168.1.20:5202/' }],
  activeEndpoint: { kind: 'lan', url: 'http://192.168.1.20:5202/' },
  wifiOnlyLargeFiles: true,
  clockOffsetMs: 0
} as never;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

describe('shouldDelegateToDesktop', () => {
  it('delegates text generation and document export work to the desktop', () => {
    expect(shouldDelegateToDesktop('帮我生成一份期末复习讲义并导出 PDF')).toMatchObject({
      delegate: true,
      kind: 'text'
    });
    expect(shouldDelegateToDesktop('把这次课的内容整理成 Word 文档')).toMatchObject({
      delegate: true,
      kind: 'text'
    });
    expect(shouldDelegateToDesktop('写一篇关于牛顿力学的报告')).toMatchObject({
      delegate: true,
      kind: 'text'
    });
  });

  it('delegates local file and desktop instructions to the desktop', () => {
    expect(shouldDelegateToDesktop('把电脑工作区里的课件整理成 Word')).toMatchObject({
      delegate: true
    });
    expect(shouldDelegateToDesktop('帮我整理电脑上的课程文件夹并批量重命名')).toMatchObject({
      delegate: true,
      kind: 'local'
    });
    expect(shouldDelegateToDesktop('在电脑上打开学习浏览器')).toMatchObject({
      delegate: true,
      kind: 'local'
    });
    expect(shouldDelegateToDesktop('交给电脑端处理：把这份总结保存到桌面')).toMatchObject({
      delegate: true
    });
  });

  it('keeps ordinary questions on the phone', () => {
    expect(shouldDelegateToDesktop('什么是极限？')).toMatchObject({
      delegate: false,
      kind: 'none'
    });
    expect(shouldDelegateToDesktop('帮我解释一下这道题的第二步')).toMatchObject({ delegate: false });
    expect(shouldDelegateToDesktop('如何把文件转成 PDF？')).toMatchObject({ delegate: false });
    expect(shouldDelegateToDesktop('   ')).toMatchObject({ delegate: false });
  });
});

describe('companion task transport', () => {
  it('builds authenticated create/read/cancel requests', () => {
    const create = buildCompanionTaskCreateRequest(CONFIG, {
      prompt: '生成讲义',
      kind: 'text',
      title: '生成讲义',
      context: { label: '复习' }
    })!;
    expect(create.url).toBe('http://192.168.1.20:5202/api/v1/companion/tasks');
    expect(create.init.method).toBe('POST');
    expect((create.init.headers as Record<string, string>).Authorization).toBe('Bearer lo_dev_abc');
    expect(JSON.parse(String(create.init.body))).toMatchObject({
      prompt: '生成讲义',
      kind: 'text',
      context: { label: '复习' }
    });
    const read = buildCompanionTaskFetchRequest(CONFIG, 'task-1')!;
    expect(read.url).toBe('http://192.168.1.20:5202/api/v1/companion/tasks/task-1');
    const cancel = buildCompanionTaskCancelRequest(CONFIG, 'task-1')!;
    expect(cancel.url).toBe('http://192.168.1.20:5202/api/v1/companion/tasks/task-1/cancel');
    expect(buildCompanionTaskCreateRequest(null, { prompt: 'x', kind: 'text' })).toBeNull();
  });

  it('surfaces the companion error message on rejected task creation', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'COMPANION_DISABLED', message: '电脑端尚未开启局域网伴侣' } }, 403)
    );
    await expect(
      createCompanionTask(CONFIG, { prompt: '生成讲义', kind: 'text' }, fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow('电脑端尚未开启局域网伴侣');
  });

  it('polls until the desktop reports a terminal result and emits progress updates', async () => {
    const states = [
      { id: 'task-1', prompt: '生成讲义', kind: 'text', status: 'pending', createdAt: 1, updatedAt: 1 },
      { id: 'task-1', prompt: '生成讲义', kind: 'text', status: 'running', progress: '读取资料…', content: '前半段', createdAt: 1, updatedAt: 2 },
      { id: 'task-1', prompt: '生成讲义', kind: 'text', status: 'done', progress: '已完成', content: '最终讲义', createdAt: 1, updatedAt: 3 }
    ];
    let index = 0;
    const fetchImpl = vi.fn(async () => jsonResponse(states[Math.min(index++, states.length - 1)]));
    const seen: string[] = [];
    const result = await waitForCompanionTask(CONFIG, 'task-1', {
      pollMs: 5,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onUpdate: (task) => seen.push(task.status)
    });
    expect(result.status).toBe('done');
    expect(result.content).toBe('最终讲义');
    expect(seen).toEqual(['pending', 'running', 'done']);
  });
});
