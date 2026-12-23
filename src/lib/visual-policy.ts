/**
 * Decides when an answer should include an interactive lo-diagram.
 * Pure rules, no network, no model calls — the prompt layer consumes the directive.
 */

export type VisualLevel = 'none' | 'suggest' | 'prefer' | 'require';
export type VisualCategory = 'geometry' | 'calculus' | 'linear-algebra' | 'probability' | 'algorithms' | 'physics' | 'mechanism';

export interface VisualPolicyInput {
  latest: string;
  mode?: string;
  earlierUserTurns?: number;
  previousHadDiagram?: boolean;
  previousConfused?: boolean;
}

export interface VisualDecision {
  level: VisualLevel;
  category?: VisualCategory;
  reason: string;
  /** Concise instruction appended to the system prompt for this turn. */
  directive: string;
  maxDiagrams: number;
}

const NO_VISUAL = /(?:不要|别|不用|无需)(?:再)?(?:画|绘图|配图|图示|图|动画|演示)|只要文字|文字就行|纯文字|不需要图/;
const EXPLICIT_VISUAL = /(?:画(?:个|一个|张|一下|出来|给我)|配(?:个|一个|张)?图|图示|画图|可视化|演示(?:一下|一遍)?|动画|动图|可交互|交互式|动态图|直观(?:展示|看看|理解)|用图(?:说明|表示|解释))/;
const CONFUSION = /(?:还是|仍然|依然|有点|完全|实在|太).{0,8}(?:不懂|不理解|不明白|难懂|难理解|难以理解|抽象|不懂|糊涂|懵|卡住)|看不懂|听不明白|理解不了|太抽象/;
const ARTIFACT_OR_ACTION = /(?:保存|写入|导出|生成|整理|制作|创建|删除|打开|读取|搜索|翻译|润色|改写|总结|概括|列出|罗列|提取|错题本|资料库|知识库|笔记|闪卡|模拟题|试卷|讲义|考点梳理|PDF)/i;
const EMOTION = /(?:心情|难过|焦虑|压力|崩溃|好累|累了|不想学|鼓励|安慰|陪我聊|郁闷|开心)/;
const FACTUAL = /(?:什么是|的定义|定义是|怎么读|怎么拼|等于多少|公式是什么|哪位|哪一年|什么时候|是谁|多少|几|是否)/;
const WHY_OR_PRINCIPLE = /(?:为什么|为啥|为何|原理|怎么理解|如何理解|怎么来的|推导|证明|直观|解释|理解)/;

const CATEGORY_RULES: Array<{ category: VisualCategory; re: RegExp; }> = [
  { category: 'linear-algebra', re: /(?:矩阵|行列式|特征值|特征向量|线性变换|基变换|秩|向量空间|线性无关|正交|投影矩阵|奇异值)/ },
  { category: 'calculus', re: /(?:极限|导数|微分|积分|级数|收敛|发散|函数图像|变化率|单调|极值|凹凸|拐点|泰勒|洛必达|渐近线|中值定理|偏导|梯度|散度|旋度)/ },
  { category: 'geometry', re: /(?:几何|三角形|四边形|圆|圆周|球|圆锥|圆柱|平面|空间|坐标系|曲线|曲面|切线|法线|投影|旋转|平移|对称|反射|极坐标|积分区域|面积元|体积元|弧长|夹角|距离公式)/ },
  { category: 'probability', re: /(?:概率|分布|期望|方差|正态|二项|泊松|抽样|回归|估计|置信区间|假设检验|协方差|相关系数|贝叶斯)/ },
  { category: 'algorithms', re: /(?:算法|排序|查找|二叉树|平衡树|红黑树|图论|最短路径|栈|队列|链表|递归|哈希|复杂度|动态规划|状态机|搜索树|并查集|前缀和)/ },
  { category: 'physics', re: /(?:受力|运动学|速度|加速度|牛顿|电场|磁场|电路|电流|电压|电阻|波动|干涉|衍射|折射|能量守恒|动量|热力学|熵|洛伦兹|电磁感应)/ },
  { category: 'mechanism', re: /(?:机制|过程|循环|反应|代谢|信号通路|细胞|分子|原子|轨道|相变|工作原理|流程|传递|反馈)/ }
];

function categoryOf(text: string): VisualCategory | undefined {
  for (const item of CATEGORY_RULES) if (item.re.test(text)) return item.category;
  return undefined;
}

function buildDirective(level: VisualLevel, category: VisualCategory | undefined, input?: Pick<VisualPolicyInput, 'previousHadDiagram' | 'previousConfused'>): string {
  const changeAngle = input?.previousHadDiagram && (level === 'require' || level === 'prefer')
    ? ' 上一轮已经配过图而用户仍未理解：不要重复同一张图，换一个角度或图型（例如从几何、分步、参数对比切入），必要时先退到更基础的概念。'
    : '';
  if (level === 'require') {
    return '【本轮图形策略】必须配 1 张可交互的 ```lo-diagram 图来解释关键关系（不要只画装饰图）：图前用一两句说明看什么，图后解释；优先把可变参数做成滑块或步骤播放，并在必要时设置 predict。' + changeAngle;
  }
  if (level === 'prefer') {
    return '【本轮图形策略】这个话题适合用图理解：优先配 1 张简洁的可交互 ```lo-diagram 图（优先让参数可调或分步演示），图前后配合简短文字解释；若题目本身不需要图则不必勉强。' + changeAngle;
  }
  if (level === 'suggest') {
    return '【本轮图形策略】若一张图能让关系更清楚，可配 1 张简洁的 ```lo-diagram 图；否则直接文字说明即可。';
  }
  return '【本轮图形策略】本轮不需要输出 lo-diagram 图，直接用文字、公式或原有工具完成（除非用户明确要求画图）。';
}

export function decideVisualPolicy(input: VisualPolicyInput): VisualDecision {
  const latest = (input.latest ?? '').trim();
  const earlier = Math.max(0, input.earlierUserTurns ?? 0);
  const none = (reason: string): VisualDecision => ({
    level: 'none', reason, directive: buildDirective('none', undefined), maxDiagrams: 0
  });
  if (!latest) return { level: 'suggest', reason: 'empty', directive: buildDirective('suggest', undefined, input), maxDiagrams: 1 };
  if (NO_VISUAL.test(latest)) return none('explicit_no_visual');
  const category = categoryOf(latest);
  if (EXPLICIT_VISUAL.test(latest)) {
    return {
      level: 'require', ...(category ? { category } : {}), reason: 'explicit_request',
      directive: buildDirective('require', category, input), maxDiagrams: 1
    };
  }
  if (ARTIFACT_OR_ACTION.test(latest)) return none('artifact_or_action');
  if (EMOTION.test(latest)) return none('emotion_companion');
  const confused = CONFUSION.test(latest);
  if (confused) {
    return {
      level: 'require', ...(category ? { category } : {}), reason: 'confusion_followup',
      directive: buildDirective('require', category, input), maxDiagrams: 1
    };
  }
  if (category) {
    const principle = WHY_OR_PRINCIPLE.test(latest);
    if (principle || (input.previousConfused && earlier > 0)) {
      return {
        level: earlier > 0 || principle ? 'prefer' : 'suggest', category,
        reason: 'concept_principle', directive: buildDirective('prefer', category, input), maxDiagrams: 1
      };
    }
    return {
      level: 'prefer', category, reason: 'concept_category',
      directive: buildDirective('prefer', category, input), maxDiagrams: 1
    };
  }
  if (FACTUAL.test(latest) || /^(?:你好|hi|hello|谢谢|在吗)/i.test(latest)) return none('factual');
  if (WHY_OR_PRINCIPLE.test(latest)) {
    return { level: 'suggest', reason: 'explanation', directive: buildDirective('suggest', undefined, input), maxDiagrams: 1 };
  }
  return none('default');
}

/** True when the turn required a diagram but the answer did not include one. */
export function shouldOfferDiagramInteraction(userText: string, assistantText: string): boolean {
  if (!userText?.trim() || !assistantText?.trim()) return false;
  if (/```\s*(?:lo-)?diagram|\[\[diagram/i.test(assistantText)) return false;
  return decideVisualPolicy({ latest: userText }).level === 'require';
}
