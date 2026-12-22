import type { IceExecutionOptions, IceToolResult } from '../types';
import { request } from '../storage/api';
import { effectResult, success } from './gateway';
import { fail, validate } from './manifest';

const NPM_PACKAGE = /^(?:@[a-z0-9][a-z0-9._-]{0,40}\/)?[a-z0-9][a-z0-9._-]{0,60}(?:@(?:[\^~]?\d[\w.-]{0,20}|latest|next))?$/;
const PIP_PACKAGE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}(?:==[A-Za-z0-9._+-]{1,30})?$/;

export function validDependencyPackage(manager: 'npm' | 'pip', name: string): boolean {
  if (!name || name.length > 100 || name.includes('..') || name.startsWith('-')) return false;
  return manager === 'npm' ? NPM_PACKAGE.test(name) : PIP_PACKAGE.test(name);
}

export async function dependencyTool(args: Record<string, unknown>, opts: IceExecutionOptions): Promise<IceToolResult> {
  const invalid = validate('deps.install', args, 'ice');
  if (invalid) return invalid;
  const manager = String(args.manager ?? '');
  const pkg = String(args.package ?? '').trim();
  const purpose = String(args.purpose ?? '').trim().slice(0, 300);
  if ((manager !== 'npm' && manager !== 'pip') || !validDependencyPackage(manager, pkg)) {
    return fail('invalid_input', '依赖名称或包管理器不允许', ['package', 'manager']);
  }
  const command = manager === 'npm'
    ? `npm install --ignore-scripts --no-audit --no-fund ${pkg}`
    : `python -m pip install --no-input ${pkg}`;
  const approved = await effectResult({
    type: 'request_authorization',
    target: 'deps.install',
    stepLabel: '确认安装依赖',
    params: {
      manager,
      package: pkg,
      purpose,
      scope: '仅安装到 Ice 独立依赖目录，不修改系统环境',
      command
    }
  }, opts);
  if (!approved.ok) return approved;
  opts.signal?.throwIfAborted();
  try {
    const response = await request('/ice-deps/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manager, package: pkg }),
      signal: AbortSignal.timeout(180_000)
    });
    const result = await response.json() as { targetDir?: string; output?: string };
    return {
      ok: true,
      data: {
        manager,
        package: pkg,
        targetDir: result.targetDir ?? '',
        output: String(result.output ?? '').slice(0, 4000)
      },
      summary: `已安装 ${manager} 包 ${pkg}`
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (!message || /令牌|fetch|Failed to fetch|NetworkError/i.test(message)) {
      return fail('not_supported', '依赖安装仅支持桌面版本地数据服务，当前无法连接本地服务');
    }
    return fail('execution_failed', message.slice(0, 400));
  }
}