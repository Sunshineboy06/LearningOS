import http from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const PORT = Number(process.env.LO_FAKE_AI_PORT || 5511);
const LOG = process.env.LO_FAKE_AI_LOG || join(tmpdir(), 'lo-agent-deepseek-234-b', 'fake-ai-requests.jsonl');
mkdirSync(dirname(LOG), { recursive: true });
const logs = [];
const openGradeCalls = new Map();
const quizCallsByTitle = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MARKERS = [
  'PRIVATE FIRST',
  'SCOPE_SECOND',
  'SCOPE_THIRD',
  'UNIQUE_LONG_FACT_1400',
  'EN2_NEW_A',
  'EN2_NEW_B',
  'RACE_A',
  'RACE_B',
  'PARTIAL_INTRO',
  'J01_READ_SENTENCE',
  'J04_CHINESE_SOURCE'
];

function writeLog(entry) {
  logs.push(entry);
  try {
    writeFileSync(LOG, logs.map((x) => JSON.stringify(x)).join('\n') + '\n', 'utf8');
  } catch {}
}

function parseJsonSafe(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

function sendJson(res, content, opts = {}) {
  if (opts.delayMs) {
    setTimeout(() => finish(), opts.delayMs);
  } else {
    finish();
  }
  function finish() {
    if (res.writableEnded) return;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      id: 'fake-coach',
      object: 'chat.completion',
      created: Date.now(),
      model: 'fake-coach',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 90, total_tokens: 210 }
    }));
  }
}

function inferCategory(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => String(m.content || '')).join('\n');
  if (system.includes('你是 Learning OS 的专业英语伴学 Coach')) return 'coach';
  if (system.includes('结构化出题助手')) return 'quiz-gen';
  if (system.includes('英语理解题判题助手')) return 'open-grade';
  if (system.includes('"score":0,"issues"')) return 'writing-grade';
  if (system.includes('素材生成与改写助手')) return 'material-gen';
  return 'plain';
}

function excerptForBlock(text, max = 72) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const firstSentence = clean.match(/^[^.!?。！？]+[.!?。！？]?/)?.[0]?.trim() || clean;
  return (firstSentence.length <= max ? firstSentence : clean.slice(0, max).trim()).trim();
}

function makeChoiceQuestion(index, block) {
  const quote = excerptForBlock(block.text);
  return {
    kind: 'choice',
    stem: `According to paragraph ${block.blockIndex + 1}, what is mainly mentioned?`,
    options: [
      'A. A minor detail unrelated to the passage',
      'B. The key point stated in the passage',
      'C. A totally invented statement',
      'D. An opposite opinion not in the text'
    ],
    answer: 'B',
    hint: `留意第 ${block.blockIndex + 1} 段的关键句。`,
    explanation: '原文直接陈述了该项内容，其余选项未在原文出现。',
    evidence: { blockIndex: block.blockIndex, quote }
  };
}

function makeOpenQuestion(index, block) {
  const quote = excerptForBlock(block.text);
  return {
    kind: 'open',
    stem: `In your own words, what does paragraph ${block.blockIndex + 1} say about ${block.text.split(/\s+/).slice(0, 2).join(' ')}?`,
    answer: 'Because of the long delay.',
    hint: '回到原文找原因句。',
    explanation: '原文给出了相关原因，作答需要体现关键要点。',
    evidence: { blockIndex: block.blockIndex, quote }
  };
}

function buildQuizReply(payload, bodyText) {
  const blocks = Array.isArray(payload?.blocks) ? payload.blocks.filter((b) => b && typeof b.text === 'string') : [];
  const title = String(payload?.title || '');
  const count = Math.max(1, Math.min(8, Number(payload?.count) || 4));
  const examStyle = payload?.examStyle || 'cet6';
  const calls = (quizCallsByTitle.get(title) || 0) + 1;
  quizCallsByTitle.set(title, calls);
  if (!blocks.length) return JSON.stringify({ questions: [] });

  if (title.includes('PARTIAL_LONG')) {
    const longBlock = blocks.find((b) => b.text.includes('UNIQUE_LONG_FACT_1400')) || blocks[blocks.length - 1];
    const word = 'UNIQUE_LONG_FACT_1400';
    const at = longBlock.text.indexOf(word);
    const quote = longBlock.text.slice(Math.max(0, at - 18), Math.min(longBlock.text.length, at + word.length + 12)).trim();
    if (calls === 1) {
      const valid = makeChoiceQuestion(1, { blockIndex: longBlock.blockIndex, text: longBlock.text });
      valid.evidence = { blockIndex: longBlock.blockIndex, quote };
      valid.stem = 'Which unique fact appears near the end of the long paragraph?';
      valid.hint = '留意长段落末尾的细节。';
      valid.options = [
        'A. The appendix was removed',
        'B. The key was hidden in the appendix',
        'C. The review was cancelled',
        'D. The launch happened early'
      ];
      valid.answer = 'B';
      const questions = [
        valid,
        {
          kind: 'choice',
          stem: 'PARTIAL_BAD_OPTIONS',
          options: ['A. only one', 'B. only two'],
          answer: 'A',
          hint: 'x',
          explanation: 'x',
          evidence: { blockIndex: longBlock.blockIndex, quote }
        },
        {
          kind: 'choice',
          stem: 'PARTIAL_NO_ANSWER_KEY',
          options: ['A. one', 'B. two', 'C. three', 'D. four'],
          answer: '',
          hint: 'x',
          explanation: 'x',
          evidence: { blockIndex: longBlock.blockIndex, quote }
        },
        {
          kind: 'choice',
          stem: 'PARTIAL_INVENTED_EVIDENCE',
          options: ['A. one', 'B. two', 'C. three', 'D. four'],
          answer: 'B',
          hint: 'x',
          explanation: 'x',
          evidence: { blockIndex: 99, quote: 'Invented quote.' }
        }
      ];
      return JSON.stringify({ questions });
    }
    const validQuestions = Array.from({ length: count }, (_, i) => {
      const q = makeChoiceQuestion(i + 1, { blockIndex: longBlock.blockIndex, text: longBlock.text });
      q.evidence = { blockIndex: longBlock.blockIndex, quote };
      q.stem = `Retry question ${i + 1}: which fact appears near the end of the long paragraph?`;
      q.options = [
        'A. The appendix was removed',
        'B. The key was hidden in the appendix',
        'C. The review was cancelled',
        'D. The launch happened early'
      ];
      q.answer = 'B';
      return q;
    });
    return JSON.stringify({ questions: validQuestions });
  }

  const questions = [];
  for (let i = 0; i < count; i++) {
    const block = blocks[i % blocks.length];
    if (examStyle === 'free') {
      questions.push(makeOpenQuestion(i + 1, block));
    } else {
      questions.push(makeChoiceQuestion(i + 1, block));
    }
  }
  return JSON.stringify({ questions });
}

function buildCoachReply(messages) {
  const lastContent = String(messages[messages.length - 1]?.content || '');
  if (lastContent.includes('"toolResults"') || lastContent.includes('"readOnlyOutputs"')) {
    if (lastContent.includes('take a break') || lastContent.includes('check_usage')) {
      return '你用对了 take a break，句子自然，语境也正确。';
    }
    if (lastContent.includes('address')) {
      return 'address 在这里作动词，常用搭配是 address the issue / address a problem（处理问题）。';
    }
    return '我已根据刚才的工具结果核对完毕。';
    return '我已根据刚才的工具结果核对完毕。';
  }
  let payload = {};
  try { payload = JSON.parse(lastContent); } catch {}
  if (!payload || typeof payload !== 'object') payload = {};
  const user = String(payload.userMessage || lastContent || '');
  const title = String(payload.material?.title || '');

  const json = (obj) => JSON.stringify(obj);

  if (user.includes('时态有问题吗')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_expressions', args: { operation: 'save', text: 'UNASKED EXPRESSION', meaning: '未请求保存的表达' } }]
    });
  }
  if (user.includes('收藏成表达')) {
    return json({
      reply: '',
      toolCalls: [{
        tool: 'manage_expressions',
        args: {
          operation: 'save',
          text: 'take a break',
          meaning: '休息一下',
          example: 'Take a break when you feel tired.'
        }
      }]
    });
  }
  if (user.includes('用我刚收藏的表达') || user.includes('用个人表达出题')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_expressions', args: { operation: 'practice' } }]
    });
  }
  if (user.includes('I take a break after class')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_expressions', args: { operation: 'check_usage', userSentence: 'I take a break after class.' } }]
    });
  }
  if (user.includes('第二段改得更学术')) {
    return json({
      reply: '我来对比原稿给出更学术的版本和修改说明。',
      toolCalls: [{ tool: 'grade_draft', args: { hintOnly: false, level: 'cet6' } }]
    });
  }
  if (user.includes('查一下 address') || user.includes('查搭配')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'lookup_word_context', args: { word: 'address', sentence: '我们必须处理这个地址。' } }]
    });
  }
  if (user.includes('请直接判第')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_quiz', args: { operation: 'grade', answer: 'Because of the long delay.' } }]
    });
  }
  if (user.includes('检查我听完的范围')) {
    return json({
      reply: '',
      toolCalls: [
        { tool: 'read_material_range', args: { startBlock: 0, endBlock: 0 } },
        {
          tool: 'manage_quiz',
          args: {
            operation: 'create',
            examStyle: 'cet6',
            count: 1,
            delivery: 'one_by_one',
            startBlock: 0,
            endBlock: 0
          }
        }
      ]
    });
  }
  if (user.includes('换一段材料再出题')) {
    return json({
      reply: '',
      toolCalls: [
        {
          tool: 'generate_material',
          args: { topic: '校园环保周', kind: '短文', language: 'en', level: 'cet6', lengthHint: 'short', mode: 'listening', basedOnCurrentMaterial: false }
        },
        { tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet6', count: 2, delivery: 'one_by_one' } }
      ]
    });
  }
  if (user.includes('我只听了最后两段') || user.includes('只听最后两段')) {
    if (user.includes('重播') && user.includes('出两道题')) {
      return json({
        reply: '先为你播放最后两段，听完后再重播这一句并出题。',
        toolCalls: [{ tool: 'control_playback', args: { action: 'play', startBlock: 1, endBlock: 2 } }]
      });
    }
    return json({
      reply: '先为你播放最后两段。',
      toolCalls: [{ tool: 'control_playback', args: { action: 'play', startBlock: 1, endBlock: 2 } }]
    });
  }
  if (user.includes('重播') && (user.includes('按六级出两道题') || user.includes('出两道题'))) {
    return json({
      reply: '',
      toolCalls: [
        { tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet6', count: 2, delivery: 'one_by_one' } },
        { tool: 'control_playback', args: { action: 'replay', startBlock: 2, endBlock: 2, sentenceIndex: 0 } }
      ]
    });
  }
  if (user.includes('按六级出四道题')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet6', count: 4, delivery: 'one_by_one' } }]
    });
  }
  if (user.includes('按六级出两道题') || user.includes('出两道题')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet6', count: 2, delivery: 'one_by_one' } }]
    });
  }
  if (user.includes('按自由问答出')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'free', count: 1, delivery: 'one_by_one' } }]
    });
  }
  if (user.includes('按六级出题')) {
    return json({
      reply: '',
      toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet6', count: 4, delivery: 'one_by_one' } }]
    });
  }
  if (user.includes('请结合当前句子解释')) {
    if (user.includes('address')) {
      return 'address 在这里作动词，意思是“处理、应对”：address this issue 指处理这个问题。';
    }
    return 'deliberate 在这里是形容词，意思是“有意识的、深思熟虑的”：a deliberate review routine 指刻意安排的复习习惯。';
  }
  if (user.includes('解释一下')) {
    return '我来解释刚才这一处：关键是把原文信息和自己的推理分开表述。';
  }
  return `我收到了你的要求：${user.slice(0, 80)}`;
}

function buildWritingGradeReply(messages) {
  let input = {};
  try { input = JSON.parse(String(messages[messages.length - 1]?.content || '{}')); } catch {}
  const text = String(input.text || '');
  const paras = text.split(/\n\s*\n/).filter((p) => p.trim());
  const second = paras[1]?.trim() || text.trim().slice(0, 120);
  const excerpt = second.slice(0, Math.min(48, second.length));
  const improvedSecond = 'Scholars increasingly recognize that the proposed methodology yields more rigorous and systematic analytical outcomes, thereby strengthening the credibility of the conclusions.';
  const improved = paras.length > 1
    ? `${paras[0]}\n\n${improvedSecond}\n\n${paras.slice(2).join('\n\n')}`.trim()
    : improvedSecond;
  return JSON.stringify({
    score: 12,
    issues: [
      {
        kind: 'word_choice',
        excerpt,
        suggestion: 'Scholars increasingly recognize that the proposed methodology yields more rigorous and systematic analytical outcomes.',
        explanation: '第二段用词偏口语，可以改用更学术的名词化与动词表达。'
      }
    ],
    improved,
    expressions: ['rigorous analytical outcomes', 'strengthen the credibility']
  });
}

function buildMaterialGenReply() {
  return JSON.stringify({
    title: '校园环保周（合成）',
    blocks: [
      'EN2_NEW_A Students organized a campus recycling week and collected old papers.',
      'EN2_NEW_B Volunteers explained how saving paper reduces daily waste.'
    ]
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'POST' && url.pathname === '/__reset') {
    logs.length = 0;
    openGradeCalls.clear();
    quizCallsByTitle.clear();
    try { writeFileSync(LOG, '', 'utf8'); } catch {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
    return;
  }
  if (req.method !== 'POST' || !url.pathname.endsWith('/chat/completions')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'not found' } }));
    return;
  }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const parsed = parseJsonSafe(body) || {};
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const category = inferCategory(messages);
    const lastContent = String(messages[messages.length - 1]?.content || '');
    let payload = {};
    try { payload = JSON.parse(lastContent); } catch {}
    const userMessage = category === 'coach' ? String(payload?.userMessage || '') : '';
    const materialTitle = category === 'coach' ? String(payload?.material?.title || '') : (category === 'quiz-gen' ? String(payload?.title || '') : '');
    const markers = MARKERS.filter((m) => body.includes(m));
    const entry = {
      at: new Date().toISOString(),
      category,
      model: parsed.model,
      messageCount: messages.length,
      userMessage: userMessage.slice(0, 160),
      materialTitle,
      markers,
      hasPrivateFirst: body.includes('PRIVATE FIRST'),
      hasLongFact: body.includes('UNIQUE_LONG_FACT_1400')
    };
    writeLog(entry);

    let content = '';
    let delayMs = 0;
    if (category === 'coach') {
      content = buildCoachReply(messages);
    } else if (category === 'quiz-gen') {
      content = buildQuizReply(payload, body);
      if (materialTitle.includes('RACE_A')) delayMs = 2600;
    } else if (category === 'open-grade') {
      let gradePayload = {};
      try { gradePayload = JSON.parse(lastContent || '{}'); } catch {}
      const stem = String(gradePayload.stem || '');
      const calls = (openGradeCalls.get(stem) || 0) + 1;
      openGradeCalls.set(stem, calls);
      content = calls === 1
        ? '{}'
        : JSON.stringify({ correct: true, feedback: '回答正确。', explanation: '重试后判题成功，原文提到了对应原因。' });
    } else if (category === 'writing-grade') {
      content = buildWritingGradeReply(messages);
    } else if (category === 'material-gen') {
      content = buildMaterialGenReply();
    } else {
      content = '好的。';
    }
    sendJson(res, content, { delayMs });
  });
});

server.listen(PORT, '127.0.0.1', () => console.log('B fake-ai listening on', PORT));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));

