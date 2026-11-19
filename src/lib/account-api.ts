import { AccountError, type AccountErrorCode } from './types';

const codes: Readonly<Record<string, AccountErrorCode>> = {
  invalid_input: 'invalid',
  invalid_credentials: 'credentials',
  username_taken: 'taken',
  registration_closed: 'registration-closed',
  unauthenticated: 'unauthorized',
  password_change_required: 'password-change-required',
  rate_limited: 'rate-limited',
  too_large: 'invalid',
  request_conflict: 'invalid',
  client_header_required: 'invalid',
  not_found: 'unavailable'
};

type Reply<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

export async function requestAccount<T>(
  path: string,
  options: { post?: true; body?: unknown; signal?: AbortSignal; timeout?: number } = {}
): Promise<T> {
  const deadline = AbortSignal.timeout(options.timeout ?? 20_000);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  let response: Response;
  let reply: Reply<T> | undefined;
  try {
    response = await fetch('./api/' + path, {
      method: options.post ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: options.post
        ? { 'X-LO-Client': '1', 'Content-Type': 'application/json' }
        : undefined,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    try {
      reply = await response.json();
    } catch {
      signal.throwIfAborted();
    }
  } catch {
    options.signal?.throwIfAborted();
    throw new AccountError('network', deadline.aborted ? '账号服务响应超时，请稍后再试' : '无法连接账号服务，请检查网络后重试');
  }
  if (response.ok && reply?.ok === true && reply.data !== undefined) return reply.data;
  const failure = reply?.ok === false ? reply.error : undefined;
  const status = response.status;
  const code = (failure && Object.hasOwn(codes, failure.code) ? codes[failure.code] : undefined) ??
    (status === 401 ? 'unauthorized' : status === 429 ? 'rate-limited' :
      status === 404 || status === 405 || response.ok ? 'unavailable' : 'server');
  throw new AccountError(code, failure?.message || (code === 'unavailable'
    ? '当前没有连接账号服务，数据只保存在本机'
    : '账号服务暂时无法处理请求，请稍后再试'), status);
}
