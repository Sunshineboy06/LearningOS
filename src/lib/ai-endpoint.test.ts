import { afterEach, describe, expect, it } from 'vitest';
import { chatEndpoint } from './ai';

type HappyWindow = Window & { happyDOM?: { setURL(url: string): void } };
const setPage = (url: string) => (window as HappyWindow).happyDOM?.setURL(url);

describe('chatEndpoint', () => {
  afterEach(() => setPage('http://localhost:3000/'));

  it('calls remote services directly', () => {
    setPage('http://localhost:5180/');
    expect(chatEndpoint('https://api.deepseek.com/v1/')).toBe('https://api.deepseek.com/v1/chat/completions');
  });

  it('routes a local service on another port through the same-origin forwarder', () => {
    setPage('http://localhost:5180/');
    expect(chatEndpoint('http://127.0.0.1:7863/v1')).toBe('http://localhost:5180/local-ai/7863/v1/chat/completions');
    expect(chatEndpoint(' http://localhost:7863/v1/ ')).toBe('http://localhost:5180/local-ai/7863/v1/chat/completions');
  });

  it('routes allow-listed remote services that reject CORS through the forwarder', () => {
    setPage('http://localhost:5180/');
    expect(chatEndpoint('https://chat.intern-ai.org.cn/api/v1')).toBe(
      'http://localhost:5180/ai-proxy/chat.intern-ai.org.cn/api/v1/chat/completions'
    );
    setPage('https://learningos.example.test/');
    expect(chatEndpoint('https://chat.intern-ai.org.cn/api/v1')).toBe('https://chat.intern-ai.org.cn/api/v1/chat/completions');
  });

  it('keeps a gateway on the page origin even when the configured port differs', () => {
    setPage('http://localhost:5173/');
    expect(chatEndpoint('http://127.0.0.1:5180/gw/workbuddy/v1')).toBe(
      'http://localhost:5173/gw/workbuddy/v1/chat/completions');
  });

  it('leaves local services alone when the app is not served locally', () => {
    setPage('https://learningos.example.test/');
    expect(chatEndpoint('http://127.0.0.1:7863/v1')).toBe('http://127.0.0.1:7863/v1/chat/completions');
  });

  it('does not forward a service on the page’s own port', () => {
    setPage('http://localhost:5180/');
    expect(chatEndpoint('http://localhost:5180/api/v1')).toBe('http://localhost:5180/api/v1/chat/completions');
  });
});
