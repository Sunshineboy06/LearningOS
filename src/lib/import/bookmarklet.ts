import { createArticle } from '../articles';
import type { Article } from '../types';
import { ImportError } from './errors';
import { extractHtml } from './html';

const IMPORT = 'learningos:import';
const ACK = 'learningos:ack';
const MAX_HTML_BYTES = 8 * 1024 * 1024;
const RETRY_MS = 300;
const TIMEOUT_MS = 15000;

interface BookmarkletMessage {
  type: typeof IMPORT;
  v: 1;
  url: string;
  title: string;
  html: string;
}

function isImportMessage(value: unknown): value is BookmarkletMessage {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<BookmarkletMessage>;
  return data.type === IMPORT && data.v === 1 && typeof data.url === 'string'
    && typeof data.title === 'string' && typeof data.html === 'string';
}

function isPageFromSender(url: string, origin: string): boolean {
  try {
    const page = new URL(url);
    return (page.protocol === 'https:' || page.protocol === 'http:') && page.origin === origin;
  } catch {
    return false;
  }
}

export function listenForBookmarklet(
  onArticle: (a: Article) => void,
  onError?: (e: ImportError) => void
): () => void {
  const seenUrls = new Set<string>();
  let active = true;

  function receive(event: MessageEvent<unknown>) {
    const data = event.data;
    const sender = event.source as Window | null;
    if (!isImportMessage(data) || !sender || typeof sender.postMessage !== 'function'
      || !isPageFromSender(data.url, event.origin)) return;

    try {
      sender.postMessage({ type: ACK }, event.origin);
    } catch {
      // A sender that has already navigated away can no longer receive the acknowledgement.
    }
    if (seenUrls.has(data.url)) return;
    seenUrls.add(data.url);

    if (data.html.length > MAX_HTML_BYTES || new TextEncoder().encode(data.html).byteLength > MAX_HTML_BYTES) {
      onError?.(new ImportError('too-large', '网页超过 8 MB，请复制正文后粘贴导入'));
      return;
    }

    void extractHtml(data.html, data.url, data.title).then(createArticle).then(
      (article) => { if (active) onArticle(article); },
      (error: unknown) => {
        if (active) onError?.(error instanceof ImportError ? error : new ImportError('parse', '网页导入失败，请重试'));
      }
    );
  }

  window.addEventListener('message', receive);
  return () => {
    active = false;
    window.removeEventListener('message', receive);
  };
}

export function bookmarkletSource(appUrl: string): string {
  const destination = new URL(appUrl, document.baseURI);
  destination.hash = '/import';
  const script = `
    (()=>{
      if(document.contentType==="application/pdf"){alert("请先下载 PDF，再把文件拖入 Learning OS。");return}
      const w=open(${JSON.stringify(destination.href)},"learningos-import");
      if(!w){alert("请允许弹出窗口后重试。");return}
      const o=${JSON.stringify(destination.origin)};
      const p={type:${JSON.stringify(IMPORT)},v:1,url:location.href,title:document.title,html:document.documentElement.outerHTML};
      const send=()=>w.postMessage(p,o==="null"?"*":o);
      const stop=()=>{clearInterval(timer);clearTimeout(timeout);removeEventListener("message",ack)};
      const ack=e=>{if(e.source===w&&e.origin===o&&e.data?.type===${JSON.stringify(ACK)})stop()};
      const timer=setInterval(send,${RETRY_MS});
      const timeout=setTimeout(stop,${TIMEOUT_MS});
      addEventListener("message",ack);
      send();
    })();
  `.trim().replace(/\n\s*/g, '');
  return 'javascript:' + script.replace(/%/g, '\\x25');
}
