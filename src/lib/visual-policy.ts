/**
 * Decides when an answer should include an interactive lo-diagram.
 * Pure rules, no network, no model calls — the prompt layer consumes the directive.
 */
import type { DiagramKind } from './diagram';

export type VisualLevel = 'none' | 'suggest' | 'prefer' | 'require';
export type VisualCategory = 'geometry' | 'calculus' | 'linear-algebra' | 'probability' | 'algorithms' | 'physics' | 'mechanism' | 'process' | 'comparison' | 'data' | 'knowledge';

export interface VisualPolicyInput {
  latest: string;
  mode?: string;
  earlierUserTurns?: number;
  previousHadDiagram?: boolean;
  previousConfused?: boolean;
  /** Kind of the previous assistant diagram, so follow-ups stay in the same medium. */
  previousDiagramKind?: '2d' | '3d' | 'both';
  /** True when the current turn visibly refers to or asks to change the previous diagram. */
  diagramFollowUp?: boolean;
}

export interface VisualDecision {
  level: VisualLevel;
  category?: VisualCategory;
  kind?: DiagramKind;
  /** Spatial / 3D topic: prefer the `lo-scene3d` engine over flattening into 2D. */
  is3D?: boolean;
  reason: string;
  /** Concise instruction appended to the system prompt for this turn. */
  directive: string;
  maxDiagrams: number;
}

const NO_VISUAL = /(?:不要|别|不用|无需)(?:再)?(?:画|绘图|配图|图示|图|动画|演示)|只要文字|文字就行|纯文字|不需要图/;
const EXPLICIT_VISUAL = /(?:画(?:个|一个|张|一下|出(?:来)?|成|给我)|画图|配(?:个|一个|张)?图|(?:生成|制作|做|创建|给(?:我)?|来|输出|展示)(?:个|一个|张|一张|幅|一幅|一下)?[^，。；！？\n]{0,14}(?:图|图示|图形|图表|示意图|轨迹图|波形图|曲线图|原理图|电路图|结构图|分布图|对比图|流程图|模拟|仿真)|用[^，。；！？\n]{0,8}图(?:画|说明|表示|解释|展示|呈现)|图示|可视化|演示(?:一下|一遍)?|动画|动图|可交互|交互式|动态图|直观(?:展示|看看|理解)|用图(?:说明|表示|解释))/;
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
  { category: 'physics', re: /(?:受力|运动学|斜抛|平抛|抛体|轨迹|速度|加速度|牛顿|简谐|弹簧|单摆|驻波|波节|波腹|谐波|电场|磁场|螺线管|电路|电流|电压|电阻|PN\s*结|半导体|二极管|波动|干涉|衍射|折射|反射|透镜|光学|能量守恒|动量|热力学|热机|气体|熵|洛伦兹|电磁感应)/i },
  { category: 'mechanism', re: /(?:机制|过程|循环|反应|代谢|信号通路|细胞|分子|原子|轨道|相变|工作原理|流程|传递|反馈)/ },
  { category: 'process', re: /(?:流程图|决策树|状态机|时序图|泳道图|数据流图|故障排查|操作流程|工作流程|步骤图|如何选择)/ },
  { category: 'comparison', re: /(?:区别|对比|对照|区分|异同|联系与区别|正例|反例)/ },
  { category: 'data', re: /(?:统计数据|直方图|箱线图|散点图|条形图|柱状图|折线图|热力图|正确率|失分情况|学习时间|趋势图|分布图)/ },
  { category: 'knowledge', re: /(?:知识图谱|知识树|思维导图|前置依赖|知识体系|知识结构|学习路径|定理关系|概念网络)/ }
];

const KIND_LABELS: Record<DiagramKind, string> = {
  function: '函数/导数图',
  geometry: '几何图',
  region: '积分区域/换序图',
  flow: '流程图',
  knowledge: '知识关系图',
  compare: '对照图',
  data: '数据图',
  vector: '向量/方向图'
};

const KIND_RULES: Array<{ kind: DiagramKind; re: RegExp }> = [
  { kind: 'region', re: /(?:三重积分|二重积分|积分区域|换序|面积元|体积元|极坐标|曲面积分|曲线积分|格林公式|高斯公式|斯托克斯公式|补面|空间交线|积分.*投影|围成(?:的)?区域|围成(?:的)?面积|所围(?:成)?(?:的)?(?:区域|面积)|曲线.*围成)/ },
  { kind: 'compare', re: /(?:区别|对比|对照|区分|异同|正例|反例)/ },
  { kind: 'flow', re: /(?:步骤|算法|执行过程|工作流程|训练过程|机制|反应|通路)/ },
  { kind: 'data', re: /(?:概率|统计|分布|数据|趋势|正确率|失分|学习时间|直方图|散点|折线|柱状|条形|箱线|热力图)/ },
  { kind: 'function', re: /(?:函数|极限|导数|微分|积分|级数|收敛|泰勒|单调|极值|凹凸|拐点|变化率|中值定理)/ },
  { kind: 'vector', re: /(?:向量|方向|法向|梯度|旋度|散度|受力|力矩|电流|磁场|电场)/ },
  { kind: 'geometry', re: /(?:几何|三角形|圆|球|锥|柱|平面|空间|坐标|曲线|曲面|切线|法线|投影|旋转|对称|夹角)/ }
];

const MULTI_DIAGRAM = /(?:三重积分|二重积分.*投影|换序|投影.*截面|截面.*投影|多连通|补面|空间交线|区域.*投影|投影.*区域)/;
const THREE_D = /(?:三维|3\s*[Dd](?![A-Za-z0-9])|立体|空间曲面|空间曲线|空间区域|球面|球体|椭球|抛物面|双曲面|马鞍面|柱面|锥面|旋转体|旋转曲面|切平面|空间向量|三重积分|曲面积分|空间几何|立体几何|二面角|异面直线|空间直角坐标|空间交线|可旋转|拖动旋转|旋转视角|切换视角|z\s*=\s*[^。；\n]*(?:x|y)|旋转一周)/i;

function is3DOf(text: string): boolean {
  return THREE_D.test(text);
}

function categoryOf(text: string): VisualCategory | undefined {
  for (const item of CATEGORY_RULES) if (item.re.test(text)) return item.category;
  return undefined;
}

function kindOf(text: string, category: VisualCategory | undefined): DiagramKind | undefined {
  if (/(?:流程图|决策树|状态机|时序图|泳道图|数据流图|故障排查)/.test(text)) return 'flow';
  if (/(?:知识图谱|知识树|思维导图|前置依赖|知识体系|知识结构|学习路径|定理关系|概念网络)/.test(text)) return 'knowledge';
  if (/(?:区别|对比|对照|区分|异同|正例|反例)/.test(text)) return 'compare';
  for (const item of KIND_RULES) if (item.re.test(text)) return item.kind;
  if (category === 'linear-algebra' || category === 'physics') return 'vector';
  if (category === 'algorithms' || category === 'mechanism' || category === 'process') return 'flow';
  if (category === 'probability' || category === 'data') return 'data';
  if (category === 'comparison') return 'compare';
  if (category === 'knowledge') return 'knowledge';
  if (category === 'geometry') return 'geometry';
  if (category === 'calculus') return 'function';
  return undefined;
}

function buildDirective(
  level: VisualLevel,
  kind: DiagramKind | undefined,
  maxDiagrams: number,
  input?: Pick<VisualPolicyInput, 'previousHadDiagram' | 'previousConfused' | 'diagramFollowUp'>,
  is3D = false
): string {
  const changeAngle = input?.previousHadDiagram && (level === 'require' || level === 'prefer')
    ? ' 上一轮已经配过图而用户仍未理解：不要重复同一张图，换一个角度或图型（例如从几何、分步、参数对比切入），必要时先退到更基础的概念。'
    : '';
  const followUp = input?.previousHadDiagram && input.diagramFollowUp && (level === 'require' || level === 'prefer')
    ? ' 本轮是对上一张图的追问：沿用上一张图的坐标、参数、符号与视角，只修改或补充用户指定的部分（如参数取值、范围、标注、方向、步骤或视角）；不要无故另起一套图，若确需新图要说明与上一张的关系。'
    : '';
  const kindHint = kind ? `首张优先${KIND_LABELS[kind]}` : '';
  const count = maxDiagrams > 1 ? '1–2' : '1';
  const fence = is3D ? 'lo-scene3d' : 'lo-visual';
  const medium = is3D
    ? '```lo-scene3d 可旋转的 3D 场景（必要时再配一张 2D 截面/投影 lo-visual 或 lo-diagram）'
    : '原生交互图解 ```lo-visual（兼容 lo-diagram）';
  const placement = '每张图只回答一个具体问题，放在对应讲解段落附近（图文邻近），不要堆到文末；图前用一两句说明看什么，图后接着解释';
  if (level === 'require') {
    return `【本轮图形策略】必须配 ${count} 张${medium}来解释关键关系（不要只画装饰图）${kindHint ? `，${kindHint}` : ''}；${placement}；优先把可变参数做成滑块或步骤播放，并在必要时设置 predict。` + changeAngle + followUp;
  }
  if (level === 'prefer') {
    return `【本轮图形策略】这个话题适合用图理解：优先配 ${count} 张简洁的${medium}${kindHint ? `，${kindHint}` : ''}（优先让参数可调或分步演示）；${placement}；若题目本身不需要图则不必勉强。` + changeAngle + followUp;
  }
  if (level === 'suggest') {
    return `【本轮图形策略】若一张图能让关系更清楚，可配 1 张简洁的 \`\`\`${fence} 图（${placement}）；否则直接文字说明即可。`;
  }
  return '【本轮图形策略】本轮不需要输出 lo-diagram 图，直接用文字、公式或原有工具完成（除非用户明确要求画图）。';
}

export function decideVisualPolicy(input: VisualPolicyInput): VisualDecision {
  const latest = (input.latest ?? '').trim();
  const earlier = Math.max(0, input.earlierUserTurns ?? 0);
  const none = (reason: string): VisualDecision => ({
    level: 'none', reason, directive: buildDirective('none', undefined, 0), maxDiagrams: 0
  });
  if (!latest) return { level: 'suggest', reason: 'empty', directive: buildDirective('suggest', undefined, 1, input), maxDiagrams: 1 };
  if (NO_VISUAL.test(latest)) return none('explicit_no_visual');
  const category = categoryOf(latest);
  const kind = kindOf(latest, category);
  const followUp = Boolean(input.diagramFollowUp && input.previousHadDiagram);
  const previous3D = input.previousDiagramKind === '3d' || input.previousDiagramKind === 'both';
  const is3D = is3DOf(latest) || (followUp && previous3D);
  const maxDiagrams = MULTI_DIAGRAM.test(latest) ? 2 : 1;
  const withKind = kind ? { kind } : {};
  const with3D = is3D ? { is3D } : {};
  const saveExistingVisual = /(?:把|将).{0,8}(?:图|图示|图表).{0,6}(?:保存|写入|导出|存到|删|删除)/.test(latest);
  if (!saveExistingVisual && EXPLICIT_VISUAL.test(latest)) {
    return {
      level: 'require', ...(category ? { category } : {}), ...withKind, ...with3D, reason: 'explicit_request',
      directive: buildDirective('require', kind, maxDiagrams, input, is3D), maxDiagrams
    };
  }
  if (ARTIFACT_OR_ACTION.test(latest)) return none('artifact_or_action');
  if (EMOTION.test(latest)) return none('emotion_companion');
  const confused = CONFUSION.test(latest);
  if (confused) {
    return {
      level: 'require', ...(category ? { category } : {}), ...withKind, ...with3D, reason: 'confusion_followup',
      directive: buildDirective('require', kind, maxDiagrams, input, is3D), maxDiagrams
    };
  }
  if (category) {
    const principle = WHY_OR_PRINCIPLE.test(latest);
    if (principle || (input.previousConfused && earlier > 0)) {
      return {
        level: earlier > 0 || principle ? 'prefer' : 'suggest', category: category,
        ...(kind ? { kind } : {}), ...with3D,
        reason: 'concept_principle', directive: buildDirective('prefer', kind, maxDiagrams, input, is3D), maxDiagrams
      };
    }
    return {
      level: 'prefer', category, ...withKind, ...with3D, reason: 'concept_category',
      directive: buildDirective('prefer', kind, maxDiagrams, input, is3D), maxDiagrams
    };
  }
  if (followUp) {
    return {
      level: 'prefer', ...(category ? { category } : {}), ...withKind, ...with3D,
      reason: 'diagram_followup', directive: buildDirective('prefer', kind, maxDiagrams, input, is3D), maxDiagrams
    };
  }
  if (FACTUAL.test(latest) || /^(?:你好|hi|hello|谢谢|在吗)/i.test(latest)) return none('factual');
  if (WHY_OR_PRINCIPLE.test(latest)) {
    return { level: 'suggest', ...with3D, reason: 'explanation', directive: buildDirective('suggest', kind, 1, input, is3D), maxDiagrams: 1 };
  }
  return none('default');
}

const FOLLOW_UP_CUE = /(?:这个图|这张图|那[张个]图|图中|图上|刚才|上一张|这里|再看|改成|换成|换[一个种]?角度|调[大中小]|变大|变小|增加|减少|范围|标注|标出|高亮|旋转|视角|方向|上半|下半|截面|投影|参数|立体|三维|3\s*[Dd](?![A-Za-z0-9])|示意图|拖动|可旋转)/;

/** Extracts diagram context from the previous assistant/user turn for prompt linkage. */
export function diagramHistoryFromAssistant(assistantText: string, userText: string): {
  previousHadDiagram: boolean;
  previousDiagramKind?: '2d' | '3d' | 'both';
  diagramFollowUp: boolean;
} {
  const had2D = /```\s*(?:lo-)?(?:visual|widget|interactive|diagram)|\[\[diagram/i.test(assistantText);
  const had3D = /```\s*lo-scene3d/i.test(assistantText);
  const previousHadDiagram = had2D || had3D;
  const previousDiagramKind = had2D && had3D ? 'both' : had3D ? '3d' : had2D ? '2d' : undefined;
  const diagramFollowUp = previousHadDiagram && FOLLOW_UP_CUE.test(userText);
  return { previousHadDiagram, ...(previousDiagramKind ? { previousDiagramKind } : {}), diagramFollowUp };
}

/** True when the turn required a diagram but the answer did not include one. */
export function shouldOfferDiagramInteraction(userText: string, assistantText: string): boolean {
  if (!userText?.trim() || !assistantText?.trim()) return false;
  if (/```\s*(?:lo-)?(?:visual|widget|interactive|scene3d|diagram)|\[\[diagram/i.test(assistantText)) return false;
  return decideVisualPolicy({ latest: userText }).level === 'require';
}
