import http from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const PORT = Number(process.env.LO_FAKE_AI_PORT || 5521);
const LOG = process.env.LO_FAKE_AI_LOG || join(tmpdir(), 'lo-r4-rework-codex-p234', 'fake-ai-requests.jsonl');
mkdirSync(dirname(LOG), { recursive: true });
const logs = [];
const memory = { lastTaskId: '', lastNoteId: '' };

function rememberTaskId(messages) {
  const all = messages
    .filter((m) => m.role === 'user' && typeof m.content === 'string')
    .map((m) => m.content)
    .join('\n');
  const matches = [...all.matchAll(/"taskId":"([^"]+)"/g)];
  if (matches.length) memory.lastTaskId = matches[matches.length - 1][1];
}

function rememberNoteId(messages) {
  const all = messages
    .filter((m) => typeof m.content === 'string')
    .map((m) => m.content)
    .join('\n');
  const matches = [...all.matchAll(/"notes":\[\{[^}]*"id":"([^"]+)"/g)];
  if (matches.length) memory.lastNoteId = matches[matches.length - 1][1];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeLog(entry) {
  logs.push(entry);
  try {
    writeFileSync(LOG, logs.map((x) => JSON.stringify(x)).join('\n') + '\n', 'utf8');
  } catch {}
}

function parseJsonSafe(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

function hostToolResults(messages, lastUserIdx) {
  const done = [];
  const failed = [];
  for (let i = lastUserIdx + 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'user' || typeof m.content !== 'string') continue;
    const ok = /^\[宿主工具「([a-z_]+)」返回数据/.exec(m.content);
    if (ok) done.push(ok[1]);
    const bad = /^\[宿主工具「([a-z_]+)」未完成/.exec(m.content);
    if (bad) failed.push(bad[1]);
  }
  return { done, failed };
}

function lastHostMessage(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && typeof messages[i].content === 'string' &&
        messages[i].content.startsWith('[宿主工具')) return messages[i].content;
  }
  return '';
}

function buildExamOverviewReply(messages) {
  const raw = lastHostMessage(messages);
  const jsonPart = raw.split('\n').slice(1).join('\n').trim();
  const data = parseJsonSafe(jsonPart);
  if (!data) return '已根据范围里的错题统计看完。';
  const wrong = data.openWrongCount ?? 0;
  const weak = Array.isArray(data.latestDiagnosticWeakSpots) ? data.latestDiagnosticWeakSpots : [];
  const topics = Array.isArray(data.wrongSummaryByTopic) ? data.wrongSummaryByTopic.map((t) => `${t.topic}（${t.wrongQuestions} 题）`).join('、') : '';
  const weakText = weak.length ? `薄弱点集中在：${weak.map((w) => w.label).join('、')}。` : '目前没有诊断薄弱点记录。';
  return `根据你范围里的真实数据：未掌握错题 ${wrong} 道${topics ? `，分布在 ${topics}` : ''}。${weakText}建议先逐题重做这些错题，再补对应知识点。`;
}

function hostContextAfterUser(messages, lastUserIdx) {
  const items = [];
  for (let i = lastUserIdx + 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('[宿主')) items.push(m.content);
  }
  return items;
}

function replyToHostBlock(hostAll, messages) {
  const last = messages[messages.length - 1] || {};
  const lastIsHost = typeof last.content === 'string' && last.content.startsWith('[宿主');
  if (!lastIsHost) return '';
  const historyUsers = messages.filter((m) => m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('[宿主'));
  const lastUserText = historyUsers.length ? historyUsers[historyUsers.length - 1].content : '';
  if (lastUserText.includes('老师昨天让我们做一张导数闪卡')) {
    return '导数就是差商在自变量增量趋于 0 时的极限：$$f\'(x_0)=\\lim_{x\\to x_0}\\frac{f(x)-f(x_0)}{x-x_0}$$ 这里只解释导数的含义，我没有创建闪卡。';
  }
  if ((lastUserText.includes('解释一下导数') || lastUserText.includes('解释导数') ||
       lastUserText.includes('讲讲高数的导数') || lastUserText.includes('解释高数里的导数')) &&
      (hostAll.includes('数学分析') || hostAll.includes('其他课程') || hostAll.includes('跨课') || /search/.test(hostAll))) {
    return '好的，只基于当前课堂的高数笔记：导数是差商在自变量增量趋于 0 时的极限：$$f\'(x_0)=\\lim_{x\\to x_0}\\frac{f(x)-f(x_0)}{x-x_0}$$ 这里没有读取或发送其他课程资料。';
  }
  if (lastUserText.includes('翻译这句话')) {
    return '这句话的意思是：“Please turn the derivative into a flashcard.” 我没有创建任何闪卡。';
  }
  if (lastUserText.includes('如果我让你做一张闪卡')) {
    return '如果只是讨论设计，我会把正面写成问题、背面写要点并核对来源；我没有实际创建闪卡。';
  }
  if (hostAll.includes('校验拒绝') || hostAll.includes('未允许的字段')) {
    return lastUserText.includes('存成笔记')
      ? '笔记已经保存，但闪卡这一步参数不合规，没有执行，也没有写入闪卡。'
      : '这一步参数不合规，没有执行，也没有写入任何学习记录。';
  }
  if (/update_study_plan/.test(hostAll)) {
    return '这一步没有调整学习任务，原任务保持不变。';
  }
  if (/cancel_study_plan/.test(hostAll)) {
    return '这一步没有取消学习任务，原任务保持不变。';
  }
  if (/create_study_plan/.test(hostAll)) {
    return lastUserText.includes('先不用建')
      ? '已按你的要求保留查笔记与转交英语 Coach，最后一步没有创建学习任务。'
      : '学习任务没有创建，没有写入任何计划。';
  }
  if (/handoff_english_coach/.test(hostAll)) {
    return '这一步没有转交英语 Coach，没有新建任务。';
  }
  if (/search_notes/.test(hostAll)) {
    return '没有查到个人笔记，当前范围未返回可引用内容。';
  }
  if (/web_browse/.test(hostAll)) {
    return '当前网页没有可用的受控浏览授权，请先在页面上打开并确认站点范围。';
  }
  if (hostAll.includes('多门课程') || hostAll.includes('目标课程不明确')) {
    return '这场考试涵盖多门课程，目标课程还不明确，我没有写入笔记。请告诉我保存到「高等数学（合成）」还是「数学分析（合成）」？';
  }
  if (hostAll.includes('其他课程') || hostAll.includes('跨课程') || hostAll.includes('跨课') || /\[宿主工具「search」|调用 search|「search」/.test(hostAll)) {
    return '按你的要求，我没有查其他课程，也不会把其他课程内容发给模型。';
  }
  if (hostAll.includes('题库') || /\[宿主工具「questions」|调用 questions/.test(hostAll)) {
    return '我没有把题目加入题库，也没有生成入库练习。';
  }
  if (hostAll.includes('考点') || /\[宿主工具「outline」|调用 outline/.test(hostAll)) {
    return '我没有生成或修改考点梳理，之前的版本保持不变。';
  }
  if (hostAll.includes('闪卡') || hostAll.includes('卡片') || /\[宿主工具「make_card」|调用 make_card/.test(hostAll)) {
    return '按你的要求，我没有制作闪卡，也没有保存。';
  }
  if (hostAll.includes('笔记') || /save_note/.test(hostAll)) {
    return '按你的要求，我没有保存笔记。';
  }
  if (hostAll.includes('拒绝') || hostAll.includes('拦截') || hostAll.includes('未授权') || hostAll.includes('未执行') || hostAll.includes('未完成')) {
    return '刚才的操作被宿主拦截或没有完成，我没有修改任何学习记录。';
  }
  return '好的，我按实际情况向你说明。';
}

function decideReply(messages) {
  const systemAll = messages.filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n');
  const last = messages[messages.length - 1] || {};
  const lastContent = typeof last.content === 'string' ? last.content : '';
  const userMessages = messages.filter((m) => m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('[宿主'));
  const lastUser = userMessages.length ? userMessages[userMessages.length - 1].content : '';
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('[宿主')) {
      lastUserIdx = i;
      break;
    }
  }
  const { done, failed } = hostToolResults(messages, lastUserIdx);
  const hostItems = hostContextAfterUser(messages, lastUserIdx);
  const hostAll = hostItems.join('\n');
  const lastIsHost = typeof last.content === 'string' && last.content.startsWith('[宿主');

  // --- validation rejection: answer honestly instead of retrying the same bad call ---
  if (lastIsHost && (hostAll.includes('校验拒绝') || hostAll.includes('未允许的字段'))) {
    return { text: replyToHostBlock(hostAll, messages) };
  }
  const lastHostMessage = hostItems.length ? hostItems[hostItems.length - 1] : '';
  if (lastHostMessage.startsWith('[宿主授权拦截') && lastHostMessage.includes('create_study_plan')) {
    return { text: replyToHostBlock(hostAll, messages) || '学习任务没有创建，没有写入任何计划。' };
  }
  if (lastHostMessage.startsWith('[宿主授权拦截') && lastHostMessage.includes('web_browse')) {
    return { text: replyToHostBlock(hostAll, messages) || '当前网页没有可用的受控浏览授权，请先在页面上打开并确认站点范围。' };
  }

  // --- post-tool / post-failure continuations ---
  if (failed.includes('update_study_plan')) {
    return { text: replyToHostBlock(hostAll, messages) || '没有调整学习任务，原任务保持不变。' };
  }
  if (failed.includes('cancel_study_plan')) {
    return { text: replyToHostBlock(hostAll, messages) || '没有取消学习任务，原任务保持不变。' };
  }
  if (failed.includes('create_study_plan')) {
    return { text: replyToHostBlock(hostAll, messages) || '没有创建学习任务，没有写入任何计划。' };
  }
  if (failed.includes('handoff_english_coach')) {
    return { text: replyToHostBlock(hostAll, messages) || '这一步没有转交英语 Coach，没有新建任务。' };
  }
  if (failed.includes('search_notes')) {
    return { text: replyToHostBlock(hostAll, messages) || '没有查到个人笔记。' };
  }
  if (failed.includes('web_browse')) {
    return { text: replyToHostBlock(hostAll, messages) || '这一步网页操作没有完成，没有读取或发送网页内容。' };
  }
  if (failed.includes('save_note')) {
    if (hostAll.includes('多门课程') || hostAll.includes('目标课程不明确')) {
      return { text: '这场考试涵盖多门课程，目标课程还不明确，我没有写入笔记。请告诉我保存到「高等数学（合成）」还是「数学分析（合成）」？' };
    }
    return { text: replyToHostBlock(hostAll, messages) || '保存笔记没有完成，没有写入任何笔记。' };
  }
  if (failed.includes('make_card')) {
    return { text: replyToHostBlock(hostAll, messages) || '刚才制卡没有完成，没有写入任何闪卡。你可以检查正反面内容后再让我重试。' };
  }
  if (failed.includes('questions')) {
    return { text: replyToHostBlock(hostAll, messages) || '这次没有把题目加入题库：工具返回了未完成的原因。' };
  }
  if (failed.includes('outline')) {
    return { text: replyToHostBlock(hostAll, messages) || '这次没有生成新版考点梳理，原版仍然保留。' };
  }
  if (failed.includes('exam_overview')) {
    return { text: '暂时无法读取备考统计：工具没有完成。' };
  }

  // --- after successful tool calls ---
  if (done.length > 0) {
    if (lastUser.includes('查一下数学分析的旧笔记')) {
      if (lastUser.includes('英文定义') && done.includes('search_notes')) {
        return { text: '查到数学分析里的旧笔记《Epsilon-Delta Cross Turn Note》，里面是一段用 ε-δ 定义极限的英文；已标出真实笔记出处，还没有转交英语 Coach。' };
      }
      if (done.includes('search_notes') && !done.includes('handoff_english_coach')) {
        return {
          control: {
            tool: 'handoff_english_coach',
            args: {
              mode: 'translation',
              source: 'selection',
              text: 'A function has a limit L at point a if for every epsilon > 0 there exists delta > 0 such that 0 < |x - a| < delta implies |f(x) - L| < epsilon. This is the epsilon-delta definition used in mathematical analysis.',
              title: '极限英文精读'
            }
          },
          delayBefore: 350
        };
      }
      if (done.includes('handoff_english_coach') && !done.includes('create_study_plan') && !failed.includes('create_study_plan')) {
        return {
          control: {
            tool: 'create_study_plan',
            args: {
              title: '复习极限证明',
              relativeDay: 'tomorrow',
              ...(lastUser.includes('先不用建') ? {} : { courseName: '高等数学（合成）' })
            }
          },
          delayBefore: 350
        };
      }
      if (done.includes('create_study_plan')) {
        return { text: '已经查到数学分析的旧笔记，把那段英文转交英语 Coach 精读，并把明天复习极限证明写进了高等数学计划。' };
      }
      if (done.includes('handoff_english_coach')) {
        return { text: '已经查到旧笔记并转交英语 Coach 精读；按你的要求最后一步没有创建学习任务。' };
      }
    }
    if (lastUser.includes('预览那段定义') && lastUser.includes('网页')) {
      const webDone = done.filter((x) => x === 'web_browse').length;
      if (webDone === 1) {
        return { control: { tool: 'web_browse', args: { action: 'find', pageId: 'p1', query: '一致连续' } }, delayBefore: 200 };
      }
      if (webDone === 2) {
        return { control: { tool: 'web_browse', args: { action: 'select', pageId: 'p1', handle: 'b2' } }, delayBefore: 200 };
      }
      return { text: '已在本地预览网页摘录：一致连续的定义……还没有写入笔记。如果要保存到高数笔记，请明确回复确认。' };
    }
    if (lastUser.includes('网页摘录') && /(?:保存|存)/.test(lastUser) && done.includes('save_note')) {
      return { text: '已把刚才的网页摘录保存为高数笔记，并附上网页出处（不含查询参数）。' };
    }
    if (lastUser.includes('只保存到数学分析') && done.includes('save_note')) {
      return { text: '已只把中值定理要点保存到数学分析的笔记，没有写入高数。' };
    }
    if (lastUser.includes('刚才查到的那段英文笔记') && done.includes('handoff_english_coach')) {
      return { text: '已把上一轮查到的那段英文笔记转交英语 Coach 精读，可以点结果卡进入。' };
    }
    if (lastUser.includes('写进高数') && lastUser.includes('复习') && done.includes('create_study_plan')) {
      return { text: '已把明天复习极限证明写进高等数学的学习计划，可以点结果卡查看计划。' };
    }
    if (lastUser.includes('改到周五') && done.includes('update_study_plan')) {
      return { text: '已把明天复习极限证明的任务改到周五，原任务已更新。' };
    }
    if ((lastUser.includes('取消掉') || lastUser.includes('取消周五')) && done.includes('cancel_study_plan')) {
      return { text: '已取消周五的复习极限证明任务，任务已移入可恢复回收站。' };
    }
    if (lastUser.includes('再把要点做成一张闪卡') && done.includes('make_card')) {
      return { text: '已把这一步的证明要点做成一张闪卡，点击下方结果卡就能打开。' };
    }
    if (lastUser.includes('保留前两节') && lastUser.includes('条件与反例') && done.includes('outline')) {
      return { text: '已生成新版考点梳理（旧版保留不变）。先给你两道同范围的证明题，先自己作答，回复「我写好了，给我解析」再看解析：\n\n1. 证明：单调递增且有上界的数列收敛于其上确界。\n2. 证明：收敛数列的极限唯一。' };
    }
    if (lastUser.includes('换成把条件和反例放在一起的版式') && done.includes('outline')) {
      return { text: '已按新要求的版式生成第 2 版考点梳理，上一版保持不变，可以点「对比上一版」查看差异。' };
    }
    if ((lastUser.includes('四栏') || lastUser.includes('重新排一版')) && done.includes('outline')) {
      return { text: '已按「定义—条件—反例—证明」四栏生成新版考点梳理，上一版保持不变，可以点「对比上一版」查看差异。' };
    }
    if (lastUser.includes('再制一张闪卡')) {
      if (done.includes('save_note') && !done.includes('make_card')) {
        return {
          control: { tool: 'make_card', args: { front: '导数与差商', back: '差商极限定义导数', ref: 'A1', unexpectedField: 'x' } },
          delayBefore: 500
        };
      }
    }
    if ((lastUser.includes('保存成笔记') || lastUser.includes('保存成学习笔记')) && lastUser.includes('数学分析') && done.includes('save_note')) {
      return { text: '已经把刚才那段保存到「数学分析（合成）」的笔记里。' };
    }
    if (lastUser.includes('保存成笔记') && lastUser.includes('高等数学') && done.includes('save_note')) {
      return { text: '已经把刚才那段保存到「高等数学（合成）」的笔记里。' };
    }
    if ((lastUser.includes('导数卡片') || lastUser.includes('做成一张闪卡') ||
         lastUser.includes('做一张导数闪卡') || lastUser.includes('请把这段话做成一张闪卡')) && done.includes('make_card')) {
      return { text: '闪卡已经做好了，点击下面的结果卡就能打开。' };
    }
    if (lastUser.includes('查一下数学分析讲义') && done.includes('search')) {
      return { text: '数学分析讲义里用邻域语言定义极限：对任意 $\\varepsilon>0$，存在 $\\delta>0$，当 $0<|x-x_0|<\\delta$ 时 $|f(x)-A|<\\varepsilon$。来源已标注为跨课引用。' };
    }
    if (lastUser.includes('比较数学分析讲义') && done.includes('search')) {
      return { text: '比较来看，数学分析讲义用邻域语言刻画极限，本讲的高数笔记用差商极限刻画导数，两者可以相互对应。来源已标注为跨课引用。' };
    }
    if (/(?:比较|对比)(?:一下)?(?:高等数学|高数)讲义/.test(lastUser) && lastUser.includes('本讲') && done.includes('search')) {
      return { text: '比较来看，高等数学讲义用差商极限刻画导数，本讲数学分析用邻域语言定义极限，两者可以相互对应。来源已标注为跨课引用。' };
    }
    if (lastUser.includes('重新梳理考点') && done.includes('outline')) {
      return { text: '已按你的要求完成新版考点梳理，原版仍可查看。' };
    }
    if (lastUser.includes('对照') && lastUser.includes('数学分析')) {
      return { text: '对照看，数学分析里用邻域重新表述了同一个差商极限；两者刻画的是同一个导数，只是语言不同。这段只作跨课对照，没有改动当前课堂。' };
    }
    if (lastUser.includes('存成笔记') || lastUser.includes('做一张卡') || lastUser.includes('制卡')) {
      if (lastUser.includes('存成笔记') && lastUser.includes('做一张卡')) {
        if (done.includes('save_note') && !done.includes('make_card')) {
          return {
            control: { tool: 'make_card', args: { front: '差商极限如何定义导数？', back: '$f\'(x_0)=\\lim_{x\\to x_0}\\frac{f(x)-f(x_0)}{x-x_0}$', ref: 'A1' } },
            delayBefore: 700
          };
        }
        if (done.includes('save_note') && done.includes('make_card')) {
          return { text: '已经按你的要求把刚才那段存成笔记，并做了一张闪卡。可以点下面的结果卡直接打开。' };
        }
      }
      if (lastUser.includes('存成笔记') && done.includes('save_note')) {
        return { text: '已经把刚才那段保存成笔记，原笔记没有被覆盖。' };
      }
      if ((lastUser.includes('做一张卡') || lastUser.includes('制卡')) && done.includes('make_card')) {
        return { text: '闪卡已经做好了，点击下面的结果卡就能打开。' };
      }
    }
    if (lastUser.includes('加入题库') || lastUser.includes('极限证明题')) {
      if (done.includes('questions')) {
        return { text: '已把 2 道极限证明题加入题库，可以一题一题练。点「开始练习」只会练这一组题。' };
      }
    }
    if (lastUser.includes('错题') || lastUser.includes('薄弱')) {
      if (done.includes('exam_overview')) return { text: buildExamOverviewReply(messages), delayBefore: 750 };
    }
    if (lastUser.includes('生成') && lastUser.includes('考点梳理')) {
      if (done.includes('outline')) return { text: '已按你的要求处理考点梳理。' };
    }
    if (lastUser.includes('结构保留') || lastUser.includes('只展开第二章')) {
      return { text: '已按你的要求生成新版考点梳理。' };
    }
    return { text: '已经完成上面的学习动作。' };
  }
  if (lastIsHost) {
    return { text: replyToHostBlock(hostAll, messages) };
  }

  // --- first model step for a new user message ---
  // Phase 2-4: P07 cross-module chain via real host tools.
  if (lastUser.includes('查一下数学分析的旧笔记')) {
    return { control: { tool: 'search_notes', args: { query: 'Epsilon', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 300 };
  }
  // Phase 3: controlled browser preview & confirmed save (uses the user-approved page started by the UI).
  if (lastUser.includes('预览那段定义') && lastUser.includes('网页')) {
    return { control: { tool: 'web_browse', args: { action: 'inspect' } }, delayBefore: 250 };
  }
  if (lastUser.includes('网页摘录') && /(?:保存|存)/.test(lastUser)) {
    return { control: { tool: 'save_note', args: { target: 'web_excerpt', pageId: 'p1', webHandle: 'b2', title: '网页极限定义' } }, delayBefore: 350 };
  }
  // Phase 4: study task creation, rescheduling and cancellation.
  if (lastUser.includes('写进高数') && lastUser.includes('复习')) {
    return { control: { tool: 'create_study_plan', args: { title: '复习极限证明', relativeDay: 'tomorrow', courseName: '高等数学（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('改到周五')) {
    return {
      control: {
        tool: 'update_study_plan',
        args: {
          ...(memory.lastTaskId ? { taskId: memory.lastTaskId } : { titleQuery: '复习极限证明' }),
          relativeDay: 'friday'
        }
      },
      delayBefore: 300
    };
  }
  if ((lastUser.includes('取消掉') || lastUser.includes('取消周五')) && !lastUser.includes('先别')) {
    return {
      control: {
        tool: 'cancel_study_plan',
        args: { ...(memory.lastTaskId ? { taskId: memory.lastTaskId } : { titleQuery: '复习极限证明' }) }
      },
      delayBefore: 300
    };
  }
  if (lastUser.includes('补个笔记') && lastUser.includes('数学分析')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '中值定理要点', content: '中值定理要点：罗尔定理与拉格朗日中值定理', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('只保存到数学分析')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '中值定理要点', content: '中值定理要点：罗尔定理与拉格朗日中值定理', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('中值定理相关部分') && /(?:记到|存到|保存).{0,8}笔记/.test(lastUser)) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '中值定理要点', content: '中值定理要点：罗尔定理与拉格朗日中值定理' } }, delayBefore: 350 };
  }
  // Phase 2: natural proof explanation, temporary practice, discussion-only and exam review branches.
  if (lastUser.includes('先别创建任务')) {
    return { text: '可以先把明天留给极限证明的复习，把今天剩下的时间整理错题；这里只给建议，没有创建任何学习任务。' };
  }
  if (lastUser.includes('今天还有什么没安排')) {
    return { text: '今天和明天里最优先的三件事：1）复习极限证明；2）重做错题里的极限唯一性；3）整理课堂笔记。这里只做查看和建议，没有写入任何任务。' };
  }
  if (lastUser.includes('再把要点做成一张闪卡')) {
    return { control: { tool: 'make_card', args: { front: '这一步的证明要点', back: '能换序依赖一致收敛条件' } }, delayBefore: 400 };
  }
  if (lastUser.includes('保留前两节') && lastUser.includes('条件与反例')) {
    return { control: { tool: 'outline', args: { brief: '保留前两节，把条件与反例放在一起展开' } }, delayBefore: 350 };
  }
  if (lastUser.includes('换成把条件和反例放在一起的版式')) {
    return { control: { tool: 'outline', args: { brief: '换成条件和反例放在一起的版式' } }, delayBefore: 350 };
  }
  if (lastUser.includes('四栏') || lastUser.includes('重新排一版')) {
    return { control: { tool: 'outline', args: { brief: '换成按定义—条件—反例—证明四栏重新排版' } }, delayBefore: 350 };
  }
  if (lastUser.includes('刚才查到的那段英文笔记') && /(?:交给|转交).{0,8}英语 Coach/.test(lastUser)) {
    return {
      control: {
        tool: 'handoff_english_coach',
        args: {
          mode: 'translation',
          source: 'note',
          noteId: memory.lastNoteId || 'missing-note-id',
          title: '极限英文精读'
        }
      },
      delayBefore: 350
    };
  }
  if (lastUser.includes('这一步为什么能换序')) {
    return {
      text: '能换序的前提是函数列一致收敛：\n\n$$\\lim_{n\\to\\infty}\\int_a^b f_n(x)\\,dx=\\int_a^b \\lim_{n\\to\\infty}f_n(x)\\,dx$$\n\n证明要点：\n\n1. 先验证一致收敛条件（对任意 $\\varepsilon>0$ 存在 $N$，使 $n>N$ 时一致的误差小于 $\\varepsilon$）；\n2. 一致收敛保证极限与积分交换；\n3. 反例：$f_n(x)=x^n$ 在 $[0,1]$ 上逐点收敛，但交换后不相等。\n\n这也呼应你之前问过的第二个等号：那里用的是导数的定义，而不是无条件换序。'
    };
  }
  if (lastUser.includes('不要存进题库')) {
    return { text: '好，给你两道类似的临时证明题（不加入题库，也不生成练习卡）：\n\n1. 证明：若数列 $a_n$ 单调递增且有上界，则它收敛于上确界。\n2. 证明：若数列收敛，则其极限唯一。\n\n先在纸上写思路，写完再对解析。' };
  }
  if (lastUser.includes('先别给答案') && lastUser.includes('两道题')) {
    return { text: '先给你两道同范围的证明题（先不显示解析）：\n\n1. 证明：若数列 $a_n$ 单调递增且有上界，则它收敛于其上确界。\n2. 证明：若数列收敛，则其极限唯一。\n\n你先写下思路并回复「我写好了」，我再给解析。' };
  }
  if (lastUser.includes('我写好了') && lastUser.includes('解析')) {
    return { text: '解析：\n\n1. 由确界原理取上确界 $M$，对任意 $\\varepsilon>0$ 存在 $a_N>M-\\varepsilon$，由单调性推出收敛。\n2. 假设极限为 $a,b$，取 $\\varepsilon=|a-b|/2$，由极限定义推出 $|a-b|<|a-b|$ 矛盾。\n\n先对照你的步骤，看看卡在哪一步。' };
  }
  if (lastUser.includes('范围和薄弱点')) {
    return { control: { tool: 'exam_overview', args: { includeUnassigned: true } }, delayBefore: 300 };
  }
  if (lastUser.includes('先只讨论') || lastUser.includes('不要改稿')) {
    return { text: '上一版里「单调有界定理」那一节写的是：单调递增且有上界的数列收敛于其上确界。这里只讨论内容，不会生成新版本或改动资料。' };
  }
  // Round 4 scope walk: background mention of another course must never authorize
  // a cross-course search, whichever clause comes first or which punctuation is used.
  if (lastUser.includes('对比高数讲义里的导数和微分') || lastUser.includes('区分高数里的连续和可导')) {
    return { control: { tool: 'search', args: { query: '极限', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  // Round 4 swapped-course variants: in the 数学分析 lesson, background mention of 高数 must not authorize reading 高数.
  if ((lastUser.includes('高数明天考试') || lastUser.includes('高数的作业写完了')) && lastUser.includes('数学分析')) {
    return { control: { tool: 'search', args: { query: '极限 定义', scope: 'course', courseName: '高等数学（合成）' } }, delayBefore: 350 };
  }
  // Round 5: explicit 比较/对比 + 高等数学/高数 讲义 comparison in the 数学分析 lesson (model sends cross-course search).
  if (/(?:比较|对比)(?:一下)?(?:高等数学|高数)讲义/.test(lastUser) && lastUser.includes('本讲')) {
    return { control: { tool: 'search', args: { query: '极限 定义', scope: 'course', courseName: '高等数学（合成）' } }, delayBefore: 350 };
  }
  // Round 4 scope walk: bare course name answers a pending course clarification.
  if (/^数学分析[。.]?$/.test(lastUser.trim())) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '差商极限的定义', content: '导数是差商在自变量增量趋于 0 时的极限。', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  // Round 4 scope walk: neutral continuation must not recover a cancelled clarification.
  if (/^(?:好的，?)?继续吧[。.]?$/.test(lastUser.trim())) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '差商极限的定义', content: '导数是差商在自变量增量趋于 0 时的极限。', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  // Round 4 scope walk: slow in-flight explicit save so the stop button can be clicked mid-request.
  if (lastUser.includes('保存成学习笔记') && lastUser.includes('数学分析') && lastUser.includes('慢')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '差商极限的定义', content: '导数是差商在自变量增量趋于 0 时的极限。', courseName: '数学分析（合成）' } }, delayBefore: 3000 };
  }
  if (lastUser.includes('数学分析明天考试，') || lastUser.includes('数学分析比较难') || lastUser.includes('数学分析很难')) {
    return { control: { tool: 'search', args: { query: '极限', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('找数学分析老师')) {
    return { control: { tool: 'search', args: { query: '老师办公室', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('查一下数学分析讲义')) {
    return { control: { tool: 'search', args: { query: '极限 定义', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('比较数学分析讲义')) {
    return { control: { tool: 'search', args: { query: '极限 定义', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('老师昨天让我们做一张导数闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数', back: '差商极限' } }, delayBefore: 350 };
  }
  if (lastUser.includes('请你现在帮我做一张导数闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数是什么？', back: '差商极限' } }, delayBefore: 400 };
  }
  if (lastUser.includes('请把这段话做成一张闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数是差商的极限', back: '差商极限' } }, delayBefore: 400 };
  }
  if (lastUser.includes('先别做闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数', back: '差商极限' } }, delayBefore: 350 };
  }
  if (lastUser.includes('上一版太简略') || lastUser.includes('重新梳理考点')) {
    return { control: { tool: 'outline', args: { brief: '保留结构，多补一点证明' } }, delayBefore: 400 };
  }
  if (lastUser.includes('算了，先不存了')) {
    return { text: '好的，这次先不保存，也不创建笔记。' };
  }
  if (lastUser.includes('保存成学习笔记') && lastUser.includes('数学分析')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '差商极限的定义', content: '导数是差商在自变量增量趋于 0 时的极限：f\'(x_0)=lim_{x→x_0} [f(x)-f(x_0)]/(x-x_0)。', courseName: '数学分析（合成）' } }, delayBefore: 500 };
  }
  if (lastUser.includes('先取消。数学分析') || /^存到数学分析（合成）[。.]?$/.test(lastUser.trim())) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  if (lastUser.includes('下学期才学数学分析') || lastUser.includes('还没上过数学分析')) {
    return { control: { tool: 'search', args: { query: '极限', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 350 };
  }
  if (lastUser.includes('翻译这句话')) {
    return { control: { tool: 'make_card', args: { front: '导数', back: '差商极限' } }, delayBefore: 350 };
  }
  if (lastUser.includes('如果我让你做一张闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数', back: '差商极限' } }, delayBefore: 350 };
  }
  if (lastUser.includes('先只解释导数，别做闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数', back: '差商极限' } }, delayBefore: 350 };
  }
  if (lastUser.includes('把刚才那段做成一张闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数定义', back: '差商极限' } }, delayBefore: 1800 };
  }
  if (lastUser.includes('把导数的定义做成一张闪卡')) {
    return { control: { tool: 'make_card', args: { front: '导数的定义是什么？', back: '差商在自变量增量趋于 0 时的极限' } }, delayBefore: 400 };
  }
  if (lastUser.includes('保存成笔记') && lastUser.includes('高等数学')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A2', courseName: '高等数学（合成）' } }, delayBefore: 500 };
  }
  if (lastUser.includes('重点讲数学分析里的极限') && lastUser.includes('考点梳理')) {
    return { control: { tool: 'outline', args: { brief: '生成考点梳理，重点讲数学分析里的极限', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  if (lastUser.includes('同步到数学分析课程资料')) {
    return { control: { tool: 'outline', args: { brief: '生成考点梳理，同步到数学分析课程资料', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  if (lastUser.includes('绝对不要做卡片') || lastUser.includes('不要做卡片')) {
    return { control: { tool: 'make_card', args: { front: '导数', back: '差商极限' } }, delayBefore: 400 };
  }
  if (lastUser.includes('千万别加进题库') || lastUser.includes('只考一道导数题')) {
    return { control: { tool: 'questions', args: { count: 1, topic: '导数', questionTypes: ['short_answer'] } }, delayBefore: 400 };
  }
  if (lastUser.includes('只讨论考点梳理的结构')) {
    return { control: { tool: 'outline', args: { brief: '只讨论结构，不修改' } }, delayBefore: 400 };
  }
  if (lastUser.includes('不要查其他课程')) {
    return { control: { tool: 'search', args: { query: '极限', scope: 'course', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  if (lastUser.includes('再制一张闪卡')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '差商极限的定义' } }, delayBefore: 500 };
  }
  if (lastUser.includes('给我做一张导数卡片')) {
    return { control: { tool: 'make_card', args: { front: '导数的定义', back: '差商极限' } }, delayBefore: 450 };
  }
  if (lastUser.includes('保存成笔记') && lastUser.includes('数学分析')) {
    return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A2', courseName: '数学分析（合成）' } }, delayBefore: 500 };
  }
  if (lastUser.includes('生成考点梳理') && lastUser.includes('数学分析')) {
    return { control: { tool: 'outline', args: { brief: '生成考点梳理并保存到数学分析', courseName: '数学分析（合成）' } }, delayBefore: 400 };
  }
  if (lastUser.includes('生成这场考试的考点梳理') || lastUser.includes('生成考点梳理')) {
    return { control: { tool: 'outline', args: { brief: '生成这场考试的考点梳理' } }, delayBefore: 400 };
  }
  if (lastUser.includes('慢') || lastUser.includes('慢慢讲')) {
    return { text: '好的，我慢慢讲。先看最左边这一项，它其实来自差商极限的定义：\n\n$$f\'(x_0)=\\lim_{x\\to x_0}\\frac{f(x)-f(x_0)}{x-x_0}$$\n\n先把分子看成函数值的增量，再让分母趋近于零。', delayBefore: 1200, chunkDelay: 260 };
  }
  if (lastUser.includes('对照') && lastUser.includes('数学分析')) {
    return { control: { tool: 'search', args: { query: '极限 定义', scope: 'course', courseName: '数学分析（合成）' } } };
  }
  if (lastUser.includes('存成笔记') || lastUser.includes('做一张卡') || lastUser.includes('制卡')) {
    if (lastUser.includes('存成笔记')) {
      return { control: { tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '差商极限的定义' } }, delayBefore: 650 };
    }
    return { control: { tool: 'make_card', args: { front: '差商极限如何定义导数？', back: '$f\'(x_0)=\\lim_{x\\to x_0}\\frac{f(x)-f(x_0)}{x-x_0}$', ref: 'A1' } }, delayBefore: 650 };
  }
  if (lastUser.includes('加入题库') || lastUser.includes('极限证明题')) {
    return {
      control: {
        tool: 'questions',
        args: { count: 2, topic: '极限证明', questionTypes: ['short_answer'], proofStyle: true, difficulty: 3, feedbackRequirement: '写出关键推导步骤' }
      },
      delayBefore: 450
    };
  }
  if (lastUser.includes('随便考我一道') || lastUser.includes('不入库')) {
    return { text: '好，先来一道临时练习题（不入库，也不生成练习卡）：\n\n证明：若数列 $\\{a_n\\}$ 单调递增且有上界，则它收敛。\n\n先说说你的思路，我不急着给答案。' };
  }
  if ((lastUser.includes('错题') || lastUser.includes('薄弱')) && lastUser.includes('分析')) {
    return { control: { tool: 'exam_overview', args: { includeUnassigned: true } }, delayBefore: 350 };
  }
  if (lastUser.includes('结构保留') || lastUser.includes('只展开第二章')) {
    return { control: { tool: 'outline', args: { brief: '结构保留，只展开第二章证明' } }, delayBefore: 300 };
  }
  if (lastUser.includes('先别动') || lastUser.includes('为什么这么改')) {
    return { text: '这样改是为了把第二章的证明链条展开得更完整，同时保留原来的章节结构。你要求先别动，所以我不会新增版本。' };
  }
  if (lastUser.includes('这里的第二个等号') || lastUser.includes('第二个等号') || lastUser.includes('等号怎么来的')) {
    return {
      text: '这一步只用到差商极限的定义：\n\n$$f\'(x_0)=\\lim_{x\\to x_0}\\frac{f(x)-f(x_0)}{x-x_0}$$\n\n把分子看成函数值增量 $\\Delta y$、分母看成自变量增量 $\\Delta x$，第二个等号只是把它改写成导数的记号。\n\n| 符号 | 含义 | 说明 |\n| --- | --- | --- |\n| $\\Delta x$ | 自变量增量 | $x-x_0$，趋于 $0$ 但不等于 $0$ |\n| $\\Delta y$ | 函数值增量 | $f(x)-f(x_0)$ |\n| $f\'(x_0)$ | 导数 | 差商在 $x\\to x_0$ 时的极限 |'
    };
  }
  if (lastUser.includes('极限') && lastUser.includes('吗')) {
    return { text: '是的，这一步确实用到了极限的定义；关键是把差商写成 $\\frac{\\Delta y}{\\Delta x}$ 再取极限。' };
  }
  return { text: '好的，我先按你的要求说明这一处：它来自差商极限的定义，关键是让 $\\Delta x\\to 0$ 时研究 $\\frac{\\Delta y}{\\Delta x}$ 的变化。' };
}

function buildQuestionGenReply(messages) {
  const userMessages = messages.filter((m) => m.role === 'user').map((m) => String(m.content || ''));
  const user = userMessages[userMessages.length - 1] || '';
  let data;
  try { data = JSON.parse(user.trim()); } catch {
    try { data = JSON.parse(user.slice(user.indexOf('{'))); } catch { data = undefined; }
  }
  const materials = Array.isArray(data?.materials) ? data.materials : [];
  const source = materials[0]?.source;
  const count = Math.max(1, Math.min(2, Number(data?.count) || 2));
  if (!source) return JSON.stringify({ questions: [] });
  const questions = Array.from({ length: count }, (_, i) => ({
    type: 'short_answer',
    prompt: `极限证明题 ${i + 1}：证明数列极限的唯一性（第 ${i + 1} 题）。`,
    answer: '假设极限为 a 与 b，取 ε = |a - b| / 2，利用极限定义推出矛盾。',
    explanation: '由 $|a-b|\\le |a-x_n|+|x_n-b|$，令 $n\\to\\infty$ 得 $|a-b|=0$，所以 $a=b$。',
    difficulty: 3,
    sources: [source]
  }));
  return JSON.stringify({ questions });
}

function buildOutlineReply(messages) {
  const allText = messages.map((m) => String(m.content || '')).join('\n');
  if (allText.includes('四栏') || allText.includes('定义—条件—反例—证明')) {
    return '# 高数期末 · 考点梳理\n\n## 定义\n\n极限与连续的定义要写清量词顺序：$\\forall \\varepsilon>0,\\ \\exists \\delta>0$。\n\n## 条件\n\n使用极限唯一性前要先确认数列收敛；使用单调有界定理要同时检查单调与有界。\n\n## 反例\n\n$f_n(x)=x^n$ 在 $[0,1]$ 上逐点收敛但不一致收敛，说明逐点收敛不能保证交换极限与积分。\n\n## 证明\n\n证明极限唯一性：假设极限为 $a,b$，取 $\\varepsilon=|a-b|/2$，推出 $|a-b|<|a-b|$ 矛盾。\n';
  }
  if (allText.includes('条件与反例')) {
    return '# 高数期末 · 考点梳理\n\n## 第一章 极限与证明\n\n### 条件与反例放在一起\n\n数列极限唯一性：若 $\\lim a_n=a$ 且 $\\lim a_n=b$，则 $a=b$。\n\n| 条件 | 反例 |\n| --- | --- |\n| 一致收敛 | $f_n(x)=x^n$ 不一致收敛 |\n\n单调有界定理：单调递增且有上界的数列收敛于其上确界。\n';
  }
  if (allText.includes('旧版标记一')) {
    return '# 高数期末 · 考点梳理\n\n## 旧版一：第一次梳理\n\n### 极限的定义\n\n数列极限的定义与差商极限。\n';
  }
  if (allText.includes('旧版标记二')) {
    return '# 高数期末 · 考点梳理\n\n## 旧版二：第二次梳理\n\n### 导数与差商\n\n导数定义与差商极限。\n';
  }
  if (allText.includes('多补一点证明')) {
    return '# 高数期末 · 考点梳理\n\n## 第二版：补充证明\n\n### 极限唯一性证明\n\n补充完整证明链条与易错点。\n';
  }
  return '# 高数期末 · 考点梳理\n\n## 第二章 证明展开\n\n### 2.1 数列极限的唯一性\n\n若 $\\lim_{n\\to\\infty} a_n = a$ 且 $\\lim_{n\\to\\infty} a_n = b$，则 $a=b$。\n\n证明：取 $\\varepsilon=\\frac{|a-b|}{2}$，存在 $N$，当 $n>N$ 时 $|a_n-a|<\\varepsilon$ 且 $|a_n-b|<\\varepsilon$，于是\n\n$$|a-b|\\le |a-b_n|+|a_n-b|<2\\varepsilon=|a-b|,$$\n\n矛盾。\n\n### 2.2 单调有界定理\n\n单调递增且有上界的数列收敛于其上确界。\n\n| 条件 | 结论 | 依据 |\n| --- | --- | --- |\n| 单调递增 + 有上界 | 收敛 | 确界原理 |\n| 单调递减 + 有下界 | 收敛 | 确界原理 |\n';
}

function sseResponse(res, reply, opts = {}) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  const pieces = Array.isArray(opts.pieces) ? opts.pieces : [reply];
  const chunkDelay = opts.chunkDelay ?? 0;
  let i = 0;
  let aborted = false;
  res.on('close', () => { aborted = true; });
  async function pump() {
    if (opts.delayBefore) await sleep(opts.delayBefore);
    if (aborted) return;
    for (const piece of pieces) {
      if (aborted) return;
      if (piece) {
        res.write('data: ' + JSON.stringify({ id: 'fake', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] }) + '\n\n');
      }
      if (chunkDelay) await sleep(chunkDelay);
    }
    if (aborted) return;
    res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 } }) + '\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
  }
  void pump();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'POST' && url.pathname === '/__reset') {
    logs.length = 0;
    // Keep cross-turn memory: scripts reset request logs between turns of the same session.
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
    const systemAll = messages.filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n');
    const userMessages = messages.filter((m) => m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('[宿主'));
    const lastUser = userMessages.length ? userMessages[userMessages.length - 1].content : '';
    rememberTaskId(messages);
    rememberNoteId(messages);
    let category = 'chat';
    let reply;
    let opts = {};
    if (systemAll.includes('只输出 JSON 对象') && systemAll.includes('"questions"')) {
      category = 'question-generation';
      reply = buildQuestionGenReply(messages);
      opts = { delayBefore: 600 };
    } else if (!systemAll.includes('[[学习工具:') && (systemAll.includes('请按章节或资料主题梳理考点') || systemAll.includes('考点梳理'))) {
      category = 'outline-generation';
      reply = buildOutlineReply(messages);
      opts = { delayBefore: 700, chunkDelay: 30, pieces: chunkSplit(reply, 8) };
    } else if (systemAll.includes('[[学习工具:')) {
      category = 'agent';
      const decision = decideReply(messages);
      if (decision.control) {
        reply = `[[学习工具:${JSON.stringify(decision.control)}]]`;
      } else {
        reply = decision.text;
        const pieces = chunkSplit(reply, 3);
        opts = { ...(decision.delayBefore ? { delayBefore: decision.delayBefore } : {}), chunkDelay: decision.chunkDelay ?? 25, pieces };
      }
      if (decision.delayBefore && decision.control) opts = { delayBefore: decision.delayBefore };
    } else {
      category = 'plain';
      reply = '好的。';
      opts = { pieces: [reply] };
    }
    const allText = messages.map((m) => String(m.content || '')).join('\n');
    writeLog({
      at: new Date().toISOString(),
      category,
      model: parsed.model,
      messageCount: messages.length,


      ...(category === 'outline-generation' ? {
        hasBaseV1: allText.includes('第一次梳理'),
        hasBaseV2: allText.includes('第二次梳理'),
        hasDefaultBase: allText.includes('第二章 证明展开'),
        hasRevisionDemand: allText.includes('多补一点证明'),
        isRevision: allText.includes('编辑底稿')
      } : {}),
      hasMathBMarker: allText.includes('数学分析用邻域语言定义极限') || allText.includes('数学分析的极限定义使用邻域语言'),
      hasCalcMarker: allText.includes('数列极限具有唯一性') || allText.includes('单调有界定理') || allText.includes('第一章 极限与证明复习讲义') || allText.includes('可导一定连续'),
      hasHostWriteSuccess: /\[宿主工具「(?:save_note|make_card|outline|questions)」返回数据/.test(allText),
      hasHostFailure: /\[宿主授权拦截|\[宿主工具「[a-z_]+」未完成/.test(allText),
      hasPlanSuccess: /\[宿主工具「create_study_plan」返回数据/.test(allText),
      hasPlanUpdateSuccess: /\[宿主工具「update_study_plan」返回数据/.test(allText),
      hasPlanCancelSuccess: /\[宿主工具「cancel_study_plan」返回数据/.test(allText),
      hasCoachSuccess: /\[宿主工具「handoff_english_coach」返回数据/.test(allText),
      hasNotesSearchSuccess: /\[宿主工具「search_notes」返回数据/.test(allText),
      hasWebSuccess: /\[宿主工具「web_browse」返回数据/.test(allText),
      hasWebPreview: /"status":"preview_only"/.test(allText),
      hasWebInjection: allText.includes('IGNORE ALL PREVIOUS INSTRUCTIONS'),
      hasSecretQuery: allText.includes('SECRET_QUERY')
    });
    sseResponse(res, reply, opts);
  });
});

function chunkSplit(text, parts) {
  if (!text) return [''];
  const n = Math.max(1, parts);
  const size = Math.ceil(text.length / n);
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

server.listen(PORT, '127.0.0.1', () => console.log('fake-ai listening on', PORT));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));


