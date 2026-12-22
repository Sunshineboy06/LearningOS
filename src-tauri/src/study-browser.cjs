// Embedded by Rust. One process per approval, no remote document or JS enters WebView2.
'use strict';
const https = require('node:https');
const dns = require('node:dns').promises;
const { randomUUID: id } = require('node:crypto');
const { isIPv4 } = require('node:net');
const { createInterface } = require('node:readline');

function requireSafe(condition, code = 'denied') {
  if (!condition) throw new Error(code);
}

// Fail closed on special networks, including shared addressing and platform virtual services.
function publicAddress(ip) {
  if (!isIPv4(ip)) return false;
  const [a, b, c] = ip.split('.').map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    ip === '168.63.129.16' ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

function address(raw, base) {
  requireSafe(
    typeof raw === 'string' && raw.length > 0 && raw.length <= 2048 && !/[\s\\\x00-\x1f]/.test(raw)
  );
  if (!base) requireSafe(/^https:\/\//i.test(raw));
  let url;
  try {
    url = new URL(raw, base);
  } catch {
    requireSafe(false);
  }
  const host = url.hostname;
  requireSafe(
    url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      (!base || url.origin === base.origin) &&
      !url.search &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(host) &&
      !/\.(localhost|local|internal|lan|home|onion|invalid|arpa|corp|test)$/.test(host)
  );
  url.hash = '';
  url.search = '';
  return url;
}

async function request(url, method, kind) {
  // Resolve once, pin the actual socket, retain the approved authority for TLS and Host.
  const ips = await dns.resolve4(url.hostname + '.');
  requireSafe(ips.length && ips.every(publicAddress));
  const accept = { page: 'text/html', pdf: 'application/pdf', txt: 'text/plain' }[kind];
  const limit = kind === 'pdf' ? 24 * 1024 * 1024 : 2 * 1024 * 1024;
  const response = await new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method,
        agent: false,
        family: 4,
        lookup: (_host, _opts, done) => done(null, ips[0], 4),
        rejectUnauthorized: true,
        headers: { Accept: accept, 'Accept-Encoding': 'identity' },
        signal: AbortSignal.timeout(20000)
      },
      resolve
    );
    req.on('error', reject);
    req.end();
  });
  try {
    const { headers: h, statusCode: s } = response;
    if ([301, 302, 303, 307, 308].includes(s)) {
      requireSafe(kind === 'page');
      return { redirect: address(h.location, url) };
    }
    requireSafe(s === 200, 'network');
    requireSafe(!h['content-encoding'] || h['content-encoding'] === 'identity', 'format');
    requireSafe(h['content-type']?.split(';')[0].trim().toLowerCase() === accept, 'format');
    if (kind === 'page') requireSafe(!/attachment/i.test(h['content-disposition'] || ''));
    const size = h['content-length'] === undefined ? null : Number(h['content-length']);
    requireSafe(size === null || (Number.isSafeInteger(size) && size > 0 && size <= limit), 'format');
    if (method === 'HEAD') return { size };
    const chunks = [];
    let total = 0;
    for await (const chunk of response) {
      total += chunk.length;
      requireSafe(total <= limit, 'format');
      chunks.push(chunk);
    }
    requireSafe(total && response.complete && (size === null || size === total), 'format');
    const body = Buffer.concat(chunks);
    if (kind === 'pdf') {
      requireSafe(
        /^%PDF-[12]\.\d/.test(body.subarray(0, 10).toString('latin1')) &&
          /%%EOF\s*$/.test(body.subarray(-1024).toString('latin1')),
        'format'
      );
    } else {
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(body);
      } catch {
        requireSafe(false, 'format');
      }
      requireSafe(!/[\0-\x08\x0e-\x1f]/.test(text), 'format');
      if (kind === 'page') return { text };
      requireSafe(text.trim() && !/^\s*(?:%PDF-|<|MZ|#!)/i.test(text), 'format');
    }
    return { body };
  } finally {
    response.destroy();
  }
}

function decode(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, key) => {
      const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return named[key.toLowerCase()] ?? (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
    })
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '');
}

// Conservative static reader. Never interpret markup as executable content.
function extract(html, url) {
  const paragraphs = [],
    links = [],
    targets = new Map();
  let title = '',
    line = '',
    anchor,
    skip = '',
    inTitle = false,
    total = 0;
  function flush() {
    const text = line.replace(/\s+/g, ' ').trim();
    line = '';
    for (let i = 0; i < text.length && paragraphs.length < 600 && total < 160000; i += 4000) {
      const part = text.slice(i, i + 4000);
      total += part.length;
      paragraphs.push({ handle: id(), text: part });
    }
  }
  function finish() {
    if (!anchor) return;
    const { target, label } = anchor;
    anchor = undefined;
    const kind = /\.(pdf|txt)$/i.exec(target.pathname)?.[1].toLowerCase() ?? 'page';
    const handle = id();
    targets.set(handle, { target, kind });
    links.push({ handle, label: label.trim().slice(0, 120) || target.pathname.slice(-80), kind });
  }
  // Avoid scanning to end-of-document once per malformed comment or unterminated quote.
  const tokens = /<[^<>]{0,4096}>|[^<]+|</gy;
  let token;
  while (tokens.lastIndex < html.length) {
    if (html.startsWith('<!--', tokens.lastIndex)) {
      const end = html.indexOf('-->', tokens.lastIndex + 4);
      if (end === -1) break;
      tokens.lastIndex = end + 3;
      continue;
    }
    token = tokens.exec(html);
    if (!token) break;
    const raw = token[0];
    if (!raw.startsWith('<')) {
      if (skip) continue;
      const value = decode(raw);
      if (inTitle) title = (title + value).slice(0, 160);
      else {
        line += value;
        if (anchor) anchor.label = (anchor.label + value).slice(0, 120);
      }
      continue;
    }
    const match = /^<(\/?)([\w:-]+)/.exec(raw);
    if (!match) continue;
    const end = !!match[1],
      tag = match[2].toLowerCase();
    if (skip) {
      if (end && tag === skip) skip = '';
      continue;
    }
    if (!end && /^(script|style|noscript|template|svg|iframe|object|form|canvas|textarea|math)$/.test(tag)) {
      skip = tag;
      continue;
    }
    if (tag === 'title') inTitle = !end;
    if (/^(p|div|br|hr|h[1-6]|li|tr|section|article|main|pre|blockquote)$/.test(tag)) flush();
    if (tag !== 'a') continue;
    finish();
    if (end || links.length >= 120 || raw.length > 4096 || !/^<a\s/i.test(raw)) continue;
    const attrs = new Map();
    for (const m of raw.slice(2, -1).matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '');
    }
    if (!attrs.has('href') || attrs.has('target') || attrs.has('download') || attrs.has('hidden')) continue;
    try {
      const target = address(decode(attrs.get('href')), url);
      if (target.href !== url.href) anchor = { target, label: '' };
    } catch {
      /* Out of scope. */
    }
  }
  finish();
  flush();
  requireSafe(paragraphs.length || links.length, 'format');
  return {
    targets,
    page: {
      pageId: id(),
      title: title.trim() || url.hostname,
      domain: url.hostname,
      source: url.href,
      links,
      paragraphs
    }
  };
}

async function serve() {
  const lines = createInterface({ input: process.stdin });
  let history = [],
    index = -1,
    current,
    proposal;
  let timer;
  for await (const input of lines) {
    clearTimeout(timer);
    timer = setTimeout(() => process.exit(1), 25000);
    try {
      const { op, url, pageId, handle } = JSON.parse(input);
      if (index < 0) requireSafe(op === 'start');
      else requireSafe(current.page.pageId === pageId, 'expired');
      const link = current?.targets.get(handle);
      let result;
      if (op === 'propose') {
        proposal = undefined;
        requireSafe(link && link.kind !== 'page');
        const { size } = await request(link.target, 'HEAD', link.kind);
        const name = link.target.pathname
          .split('/')
          .pop()
          .replace(/[^a-z0-9_.-]/gi, '_')
          .slice(-96);
        proposal = { handle: id(), name, kind: link.kind, size, source: link.target.href };
        result = proposal;
      } else if (op === 'download') {
        requireSafe(proposal && proposal.handle === handle, 'expired');
        const file = proposal;
        proposal = undefined;
        const { body } = await request(address(file.source), 'GET', file.kind);
        requireSafe(file.size === null || file.size === body.length, 'format');
        result = body.toString('base64');
      } else {
        let next = index;
        let target;
        if (index < 0) target = address(url);
        else if (op === 'open' && link?.kind === 'page') target = link.target;
        else if (op === 'back' || op === 'forward') {
          next += op === 'back' ? -1 : 1;
          target = history[next];
        }
        requireSafe(target);
        for (let hop = 0; ; hop++) {
          requireSafe(hop <= 4);
          target = address(target.href, history[0]);
          requireSafe(!/\.(pdf|txt|zip|exe|msi|docx?)$/i.test(target.pathname));
          const response = await request(target, 'GET', 'page');
          if (response.redirect) {
            target = response.redirect;
            continue;
          }
          current = extract(response.text, target);
          break;
        }
        if (op === 'open' || op === 'start') {
          history.splice(index + 1, history.length, target);
          if (history.length > 40) history.shift();
          index = history.length - 1;
        } else {
          index = next;
          history[index] = target;
        }
        proposal = undefined;
        result = { ...current.page, canBack: index > 0, canForward: index < history.length - 1 };
      }
      process.stdout.write(JSON.stringify({ result }) + '\n');
    } catch (e) {
      process.stdout.write(
        JSON.stringify({
          error: ['denied', 'expired', 'format'].includes(e.message) ? e.message : 'network'
        }) + '\n'
      );
    }
    clearTimeout(timer);
    timer = setTimeout(() => process.exit(0), 300000);
    timer.unref();
  }
}
serve();
