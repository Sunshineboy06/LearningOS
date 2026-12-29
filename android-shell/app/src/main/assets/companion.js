(() => {
  const original = window.fetch.bind(window);
  const lan = window.__LO_LAN__;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.protocol !== 'http:' || !url.pathname.startsWith('/api/v1/')) return original(input, init);
    const req = new Request(input, init);
    const id = lan.prepare(req.url, req.method, JSON.stringify(Object.fromEntries(req.headers)));
    if (!id) throw new TypeError('仅允许私有网络伴侣地址');
    try {
      if (!['GET', 'HEAD'].includes(req.method)) {
        const body = await req.blob();
        for (let i = 0; i < body.size; i += 24576) {
          if (req.signal.aborted) throw new DOMException('已取消', 'AbortError');
          const bytes = new Uint8Array(await body.slice(i, i + 24576).arrayBuffer());
          if (!lan.chunk(id, btoa(String.fromCharCode(...bytes)))) throw new Error('上传缓存写入失败');
        }
      }
      return await original('/__companion/' + id, { signal: req.signal, cache: 'no-store' });
    } finally { lan.cancel(id); }
  };
})();
