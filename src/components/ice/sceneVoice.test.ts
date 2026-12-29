import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ICE_VOICE_PACK } from './iceVoicePack';
import { chooseCue, listenForScenes } from './sceneVoice';
import { isIceVoiceMuted, setIceVoiceMuted, stopIceSpeech } from './iceVoice';
import { approvalCue, iceCue, quietIce } from '../../iceVoiceEvents';
import { greetTurn, replyCue, toolCue } from '../../lib/ice/voiceCue';

class FakeAudio {
  static instances: FakeAudio[] = [];
  src: string;
  preload = '';
  currentTime = 0;
  paused = true;
  onplay: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(src: string) {
    this.src = src;
    FakeAudio.instances.push(this);
  }
  play() {
    this.paused = false;
    this.onplay?.();
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

function collectCues(): { ids: string[]; stop: () => void } {
  const ids: string[] = [];
  const handler = (event: Event) => ids.push(...((event as CustomEvent<string[]>).detail ?? []));
  window.addEventListener('lo:ice-cue', handler);
  return { ids, stop: () => window.removeEventListener('lo:ice-cue', handler) };
}

describe('Ice scenes', () => {
  const now = new Date(2026, 11, 29, 10).getTime();
  let stopScenes: (() => void) | undefined;
  let listener: { ids: string[]; stop: () => void } | undefined;

  beforeEach(() => {
    localStorage.clear();
    setIceVoiceMuted(false);
    stopIceSpeech();
    FakeAudio.instances = [];
    vi.stubGlobal('Audio', FakeAudio);
  });

  afterEach(() => {
    stopScenes?.();
    stopScenes = undefined;
    listener?.stop();
    listener = undefined;
    stopIceSpeech();
    setIceVoiceMuted(false);
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('shares quiet periods across scenes and limits hourly interruptions', () => {
    const first = chooseCue(['read_04'], [], now, 0);
    expect(first).toBe('read_04');
    const log = [{ id: 'read_04', at: now }];
    expect(chooseCue(['exam_08'], log, now + 5000, 0)).toBeUndefined();
    expect(chooseCue(['read_06'], log, now + 310000, 0)).toBeUndefined();
    expect(chooseCue(['exam_08'], log, now + 310000, 0)).toBe('exam_08');
    expect(chooseCue(['exam_08'], Array(4).fill(log[0]), now + 310000, 0)).toBeUndefined();
    expect(chooseCue(['exam_08'], [], now, .99)).toBeUndefined();
    expect(chooseCue(['today_01'], [], new Date(2026, 11, 29, 1).getTime(), 0)).toBeUndefined();
  });

  it('deduplicates by group and keeps a persisted hourly budget across reloads', () => {
    const sameGroup = [{ id: 'read_04', at: now }];
    // Same group (read_*) waits longer than a different group.
    expect(chooseCue(['read_06'], sameGroup, now + 9 * 60_000, 0)).toBeUndefined();
    expect(chooseCue(['read_06'], sameGroup, now + 16 * 60_000, 0)).toBe('read_06');
    // Different group only shares the global 5-minute interval.
    expect(chooseCue(['exam_08'], sameGroup, now + 299_000, 0)).toBeUndefined();
    expect(chooseCue(['exam_08'], sameGroup, now + 301_000, 0)).toBe('exam_08');
    // Four cues within the hour consume the budget even for explicit families.
    const fullLog = [0, 1, 2, 3].map((i) => ({ id: 'pet_01', at: now - i * 60_000 }));
    expect(chooseCue(['pet_02'], fullLog, now + 1000, 0)).toBeUndefined();
    // Log entries older than an hour are pruned when choosing.
    const oldLog = [0, 1, 2, 3].map((i) => ({ id: 'pet_01', at: now - 61 * 60_000 - i * 60_000 }));
    expect(chooseCue(['pet_02'], oldLog, now, 0)).toBe('pet_02');
    // Fresh ids are preferred before repeating one from the same log.
    const seen = [{ id: 'pet_01', at: now - 4 * 60_000 }];
    expect(chooseCue(['pet_01', 'pet_02'], seen, now, 0)).toBe('pet_02');
  });

  it('keeps the rendered voice pack and asset directory consistent with all 204 scenario ids', () => {
    const scenario = ICE_VOICE_PACK.filter((clip) => !clip.id.startsWith('onboarding_'));
    expect(scenario).toHaveLength(204);
    expect(ICE_VOICE_PACK.filter((clip) => clip.id.startsWith('onboarding_'))).toHaveLength(11);

    const voiceDir = path.resolve('public/ice/voice');
    for (const clip of ICE_VOICE_PACK) {
      expect(clip.file, `${clip.id} file mapping`).toBe(`${clip.id}.ogg`);
      expect(fs.existsSync(path.join(voiceDir, clip.file)), `${clip.id} audio exists`).toBe(true);
    }

    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|svelte)$/.test(entry.name) && !entry.name.includes('.test.')) sources.push(full);
      }
    };
    walk(path.resolve('src'));
    const text = sources
      .filter((file) => path.basename(file) !== 'iceVoicePack.ts')
      .map((file) => fs.readFileSync(file, 'utf8'))
      .join('\n');
    const missing = scenario
      .filter((clip) => !text.includes(`'${clip.id}'`) && !text.includes(`"${clip.id}"`) && !text.includes(`\`${clip.id}\``))
      .map((clip) => clip.id);
    expect(missing).toEqual([]);
  });

  it('never auto-plays while muted, hidden, night-time or media is busy', () => {
    stopScenes = listenForScenes();
    setIceVoiceMuted(true);
    iceCue('pet_01');
    expect(FakeAudio.instances).toHaveLength(0);
    setIceVoiceMuted(false);

    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    iceCue('pet_01');
    expect(FakeAudio.instances).toHaveLength(0);
    hidden.mockRestore();

    const media = document.createElement('audio');
    Object.defineProperty(media, 'paused', { configurable: true, value: false });
    document.body.appendChild(media);
    iceCue('pet_01');
    expect(FakeAudio.instances).toHaveLength(0);
    media.remove();

    // Non-explicit scenes stay silent at night.
    const systemTime = vi.spyOn(Date.prototype, 'getHours').mockReturnValue(1);
    expect(chooseCue(['today_01'], [], now, 0)).toBeUndefined();
    // Explicit user actions (pet/look/intro/start) still respect the shared cooldown.
    iceCue('pet_01');
    expect(FakeAudio.instances).toHaveLength(1);
    expect(localStorage.getItem('lo.ice.voice.history.v1')).toContain('pet_01');
    iceCue('pet_02');
    expect(FakeAudio.instances).toHaveLength(1);
    systemTime.mockRestore();
  });

  it('goes quiet for recording and original audio, then resumes listening', () => {
    stopScenes = listenForScenes();
    iceCue('look_01');
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].paused).toBe(false);

    quietIce('recording', true);
    expect(FakeAudio.instances[0].paused).toBe(true);
    localStorage.removeItem('lo.ice.voice.history.v1');
    iceCue('look_02');
    expect(FakeAudio.instances).toHaveLength(1);

    quietIce('recording', false);
    iceCue('look_02');
    expect(FakeAudio.instances).toHaveLength(2);
  });

  it('distinguishes actual tool outcomes without reporting false success', () => {
    const fail = (code: string, recoverable = false) => ({ ok: false as const, code, message: 'x', recoverable, suggestions: [] });
    expect(toolCue('files.export_pdf', 'done')).toEqual(['file_02']);
    expect(toolCue('files.export_pdf', 'failed')).toEqual(['file_08']);
    expect(toolCue('files.export_pdf', 'cancelled')).not.toContain('file_02');
    expect(toolCue('courses.create', 'done')).toEqual(['course_05']);
    expect(toolCue('courses.create', 'error')).not.toContain('course_05');
    expect(toolCue('courses.create', 'cancelled')).toEqual(['chat_15']);
    expect(toolCue('courses.create', 'done', fail('denied'))).toEqual(['safe_09']);
    expect(toolCue('courses.create', 'done', fail('cancelled'))).toEqual(['chat_15']);
    expect(toolCue('courses.create', 'done', fail('expired'))).toEqual(['safe_04']);
    expect(toolCue('files.create', 'done', fail('conflict'))).toEqual(['file_09']);
    expect(toolCue('files.write', 'done', { ok: true, data: null }, { path: 'notes.md' })).toEqual(['file_01']);
    expect(toolCue('plan.update_task', 'done', { ok: true, data: null }, { status: 'done' })).toEqual(['today_06']);
    expect(toolCue('plan.update_task', 'done', { ok: true, data: null }, { dueDate: '明天' })).toEqual(['today_10']);
    expect(toolCue('nav.open_today', 'running')).toEqual(['chat_23']);
    expect(toolCue('memory.search', 'running')).toEqual(['chat_07']);
  });

  it('maps rejections, timeouts and short social turns to matching clips', () => {
    listener = collectCues();
    approvalCue('memory.create');
    expect(listener.ids).toEqual(['trace_06']);
    approvalCue('memory.create', true);
    expect(listener.ids).toEqual(['trace_06', 'trace_07']);
    approvalCue('files.write');
    expect(listener.ids.at(-1)).toBe('safe_02');
    approvalCue('files.delete');
    expect(listener.ids.at(-1)).toBe('safe_14');
    approvalCue('library.send');
    expect(listener.ids.at(-1)).toBe('safe_15');
    approvalCue('files.write', true);
    expect(listener.ids.at(-1)).toBe('safe_03');

    listener.ids.length = 0;
    greetTurn('你好');
    expect(listener.ids).toEqual(['pet_07']);
    greetTurn('晚安');
    expect(listener.ids.at(-1)).toBe('pet_14');
    replyCue('找到了，原文在这儿。');
    expect(listener.ids.at(-1)).toBe('chat_24');
    replyCue('我们一步一步来，先看已知条件。');
    expect(listener.ids.at(-1)).toBe('exam_16');
  });
});
