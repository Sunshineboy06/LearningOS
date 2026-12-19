export const DEFAULT_NICKNAME = '';

export function nickname() {
  const saved = Array.from(localStorage.getItem('lo.nickname')?.trim() ?? '').slice(0, 12).join('');
  return saved || DEFAULT_NICKNAME;
}

export function greetingEnabled() {
  return localStorage.getItem('lo.greeting.ai') !== 'false';
}

export function saveNickname(value: string) {
  const next = Array.from(value.trim()).slice(0, 12).join('') || DEFAULT_NICKNAME;
  if (next !== nickname()) localStorage.removeItem('lo.greeting.last');
  localStorage.setItem('lo.nickname', next);
  return next;
}

export function setGreetingEnabled(enabled: boolean) {
  localStorage.setItem('lo.greeting.ai', String(enabled));
  if (!enabled) localStorage.removeItem('lo.greeting.last');
}

const lines = {
  早上好: ['今天想从哪一段开始读？', '挑个想弄懂的问题吧。'],
  中午好: ['午间有空的话，读一小段就好。'],
  下午好: ['挑一页感兴趣的内容，慢慢读。'],
  晚上好: ['留一点时间，试着用自己的话讲一遍。'],
  夜深了: ['把想问的问题留下，明天再慢慢想。']
};

export function greetingPeriod(hour: number) {
  return hour < 5 || hour >= 23 ? '夜深了' : hour < 11 ? '早上好' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
}

export function initialGreeting(day: string, period: keyof typeof lines) {
  try {
    const cache = JSON.parse(localStorage.getItem('lo.greeting.last') ?? 'null');
    if (greetingEnabled() && cache?.day === day && cache.name === nickname() && typeof cache.line === 'string' && cache.line)
      return cache.line;
  } catch { /* Fall back to local copy. */ }
  const options = lines[period];
  return options[Math.floor(Math.random() * options.length)];
}
