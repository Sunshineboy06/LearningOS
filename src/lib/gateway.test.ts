import { afterEach, expect, it, vi } from 'vitest';
import { getAiSettings, testAiConnection } from './ai';
import { listAiProviders, resolveAiProvider, saveAiProvider } from './ai-providers';
import {
  gatewayAvailable, listGatewayAccounts, startGatewayLogin, pollGatewayLogin, logoutGateway, chooseGatewayModel,
  getGatewayCredits, claimGatewayCheckin, listGatewayModels, isProviderUsable, gatewayLoggedIn, forgetGateway,
  getGatewayOrder, setGatewayOrder, getGatewayModel
} from './gateway';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  for (const id of ['workbuddy','workbuddy-intl','trae','codearts'] as const) forgetGateway(id);
});

it('works without a gateway and leaves an existing user key intact', async () => {
  vi.stubGlobal('fetch',vi.fn(async () => new Response('<html></html>')));
  expect(await gatewayAvailable()).toBe(false);
  const saved = saveAiProvider({baseUrl:'https://example.test/v1',model:'chat',apiKey:'test-key'});
  expect(isProviderUsable(saved)).toBe(true);
  expect(isProviderUsable({...saved,enabled:false})).toBe(false);
  expect(isProviderUsable({...saved,apiKey:'',gateway:'workbuddy'})).toBe(false);
  expect(resolveAiProvider()?.id).toBe(saved.id);
});

it('routes authorized gateway settings without any client bearer and restores BYOK after logout', async () => {
  const requests: [string,RequestInit][] = [];
  vi.stubGlobal('fetch',vi.fn(async (path:string, init:RequestInit) => {
    requests.push([path,init]);
    if (path === '/gw/health') return Response.json({ok:true,providers:['workbuddy']});
    if (path.endsWith('/account')) return Response.json({loggedIn:false});
    if (path.endsWith('/login/start')) return Response.json({authUrl:'https://www.workbuddy.cn/login'});
    if (path.endsWith('/login/poll')) return Response.json({loggedIn:true,nickname:'用户'});
    if (path.endsWith('/v1/models')) return Response.json({data:[{id:'a'},{id:'b'}]});
    if (path.endsWith('/credits')) return Response.json({available:0});
    if (path.endsWith('/checkin')) return Response.json({ok:true,already:true});
    if (path.endsWith('/logout')) return Response.json({ok:true});
    return Response.json({choices:[{message:{content:'OK'}}]});
  }));
  const saved = saveAiProvider({baseUrl:'https://example.test/v1',model:'chat',apiKey:'test-key'});
  expect(await gatewayAvailable()).toBe(true);
  expect(await listGatewayAccounts()).toHaveLength(1);
  expect((await startGatewayLogin('workbuddy')).authUrl).toContain('workbuddy.cn');
  await pollGatewayLogin('workbuddy');
  expect(gatewayLoggedIn('workbuddy')).toBe(true);
  await listGatewayModels('workbuddy');
  chooseGatewayModel('workbuddy','b');
  expect((await getGatewayCredits('workbuddy')).available).toBe(0);
  expect((await claimGatewayCheckin('workbuddy')).already).toBe(true);
  const active = resolveAiProvider()!;
  expect(active).toMatchObject({model:'b',gateway:'workbuddy',apiKey:''});
  expect(isProviderUsable(active)).toBe(true);
  expect(resolveAiProvider(saved.id)?.id).toBe(saved.id);
  await testAiConnection({...active,apiKey:'test-key',baseUrl:'https://outside.test/v1'});
  const [url, init] = requests.at(-1)!;
  expect(new URL(url).pathname).toBe('/gw/workbuddy/v1/chat/completions');
  expect(new URL(url).origin).toBe(location.origin);
  expect(init.headers).toMatchObject({'X-LO-Gateway':'1'});
  expect(JSON.stringify(requests)).not.toContain('test-key');
  await logoutGateway('workbuddy');
  expect(listAiProviders()).toHaveLength(1);
  expect(getAiSettings()?.apiKey).toBe('test-key');
});

it('prefers WorkBuddy, then Trae, then CodeArts and ignores expired sessions', async () => {
  const ids = ['codearts','trae','workbuddy'] as const;
  vi.stubGlobal('fetch',async (url:string) => url.endsWith('/v1/models') ?
    Response.json({data:[{id:'test-model'}]}) : Response.json({loggedIn:true}));
  for (const id of ids) {
    await pollGatewayLogin(id);
    await listGatewayModels(id);
  }
  for (const id of [...ids].reverse()) {
    expect(resolveAiProvider()?.gateway).toBe(id);
    forgetGateway(id);
  }
  expect(resolveAiProvider()).toBeNull();
});

it('coalesces concurrent account listings and validates Trae auth hosts', async () => {
  let accountCalls = 0;
  let traeAuthUrl = 'https://evil.example/authorization';
  vi.stubGlobal('fetch',vi.fn(async (path:string) => {
    if (path === '/gw/health') return Response.json({ok:true,providers:['trae']});
    if (path.endsWith('/trae/account')) {
      accountCalls++;
      await new Promise(resolve => setTimeout(resolve, 10));
      return Response.json({loggedIn:false});
    }
    if (path.endsWith('/trae/login/start')) return Response.json({authUrl:traeAuthUrl});
    return Response.json({});
  }));
  const [a,b] = await Promise.all([listGatewayAccounts(), listGatewayAccounts()]);
  expect(a).toHaveLength(1);
  expect(b).toEqual(a);
  expect(accountCalls).toBe(1);
  await expect(startGatewayLogin('trae')).rejects.toThrow('授权地址无效');
  traeAuthUrl = 'https://api.trae.cn/authorization?login_version=1';
  expect((await startGatewayLogin('trae')).authUrl).toContain('https://api.trae.cn/');
});

it('persists provider priority order and prefers the flash-1214 default model', async () => {
  expect(getGatewayOrder()).toEqual(['workbuddy','workbuddy-intl','trae','codearts']);
  vi.stubGlobal('fetch',async (url:string) => {
    if (url.endsWith('/v1/models')) return Response.json({data:[
      {id:'other-model'},{id:'deepseek-v4.1-flash-1214'}
    ]});
    return Response.json({loggedIn:true});
  });
  for (const id of ['workbuddy','trae','codearts'] as const) {
    await pollGatewayLogin(id);
    await listGatewayModels(id);
  }
  expect(getGatewayModel('trae')).toBe('deepseek-v4.1-flash-1214');
  expect(setGatewayOrder(['codearts','workbuddy','trae'])).toEqual(['codearts','workbuddy','trae','workbuddy-intl']);
  expect(getGatewayOrder()).toEqual(['codearts','workbuddy','trae','workbuddy-intl']);
  expect(resolveAiProvider()?.gateway).toBe('codearts');
  setGatewayOrder(['trae','codearts','workbuddy','workbuddy-intl']);
  expect(resolveAiProvider()?.gateway).toBe('trae');
});
