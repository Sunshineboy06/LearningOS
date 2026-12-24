<script lang="ts">
  import { tick } from 'svelte';
  import {
    classifyMasteryStatus,
    createKnowledgePoint,
    deleteKnowledgePoint,
    listFlashcards,
    listKnowledgePoints,
    onFlashcardsChanged,
    onKnowledgeChanged,
    recalculateSpaceMastery,
    recordKnowledgeAttempt,
    updateKnowledgePoint,
    type Flashcard,
    type KnowledgeMasteryLevel,
    type KnowledgePoint
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    spaceId: string;
    /** Inside the course "知识与练习" page: the course status bar already shows mastery. */
    embedded?: boolean;
    focusKpId?: string;
  }

  let { spaceId, embedded = false, focusKpId }: Props = $props();

  interface TreeRow {
    kp: KnowledgePoint;
    depth: number;
    hasChildren: boolean;
    childrenCount: number;
    status: KnowledgeMasteryLevel;
    flashcardCount: number;
    accuracy: number;
  }

  interface GraphNode {
    id: string;
    name: string;
    score: number;
    status: KnowledgeMasteryLevel;
    x: number;
    y: number;
    level: number;
  }

  interface GraphEdge {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  let points = $state<KnowledgePoint[]>([]);
  let cards = $state<Flashcard[]>([]);
  let loading = $state(true);

  let statusFilter = $state<'all' | 'weak_all' | KnowledgeMasteryLevel>('all');
  let search = $state('');
  let chartMode = $state<'graph' | 'bars'>('graph');
  let collapsedIds = $state<Set<string>>(new Set());
  let expandedDetailIds = $state<Set<string>>(new Set());
  let highlightedId = $state<string | null>(null);
  let kpTargetMessage = $state('');
  let locatedKpKey = '';

  // Recalculate & messages
  let recalculating = $state(false);
  let feedback = $state('');
  let errorMsg = $state('');

  // Modal state
  let showModal = $state(false);
  let editingPoint = $state<KnowledgePoint | null>(null);
  let formName = $state('');
  let formParentId = $state('');
  let formDescription = $state('');
  let formScore = $state(0);
  let formError = $state('');
  let savingForm = $state(false);

  // Delete confirm
  let confirmingDeleteId = $state<string | null>(null);

  async function refresh() {
    const [kps, spaceCards] = await Promise.all([
      listKnowledgePoints(spaceId),
      listFlashcards({ spaceId })
    ]);
    points = kps;
    cards = spaceCards;
    loading = false;
  }

  $effect(() => {
    const currentSpace = spaceId;
    if (!currentSpace) return;
    loading = true;
    void refresh();
    const unsubKp = onKnowledgeChanged(() => {
      void refresh();
    });
    const unsubFc = onFlashcardsChanged(() => {
      void refresh();
    });
    return () => {
      unsubKp();
      unsubFc();
    };
  });

  // Locate a deep-linked knowledge point once data is loaded: clear filters, expand it (and its
  // ancestors), highlight and scroll into view; missing targets get an explicit notice.
  $effect(() => {
    if (loading) return;
    const id = focusKpId?.trim() || '';
    if (!id) return;
    const key = `${spaceId}|${id}`;
    if (locatedKpKey === key) return;
    locatedKpKey = key;
    const found = points.find((item) => item.id === id);
    if (!found) {
      kpTargetMessage = '找不到这个知识点，它可能已被删除或不属于当前课程。';
      return;
    }
    kpTargetMessage = '';
    statusFilter = 'all';
    search = '';
    focusNode(id);
    void tick().then(() => {
      const target = Array.from(document.querySelectorAll<HTMLElement>('[data-kp-id]')).find(
        (node) => node.dataset.kpId === id
      );
      target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
  });

  let cardCountByKp = $derived.by(() => {
    const map = new Map<string, number>();
    for (const c of cards) {
      if (!c.knowledgePointId) continue;
      map.set(c.knowledgePointId, (map.get(c.knowledgePointId) ?? 0) + 1);
    }
    return map;
  });

  let summary = $derived.by(() => {
    let mastered = 0;
    let learning = 0;
    let weak = 0;
    let unstarted = 0;
    let sum = 0;
    for (const kp of points) {
      sum += kp.masteryScore;
      const st = classifyMasteryStatus(kp, cardCountByKp.get(kp.id) ?? 0);
      if (st === 'mastered') mastered++;
      else if (st === 'learning') learning++;
      else if (st === 'weak') weak++;
      else unstarted++;
    }
    const total = points.length;
    const overall = total > 0 ? Math.round(sum / total) : 0;
    return { total, overall, mastered, learning, weak, unstarted };
  });

  // Build ordered tree rows
  let allTreeRows = $derived.by(() => {
    const byId = new Map(points.map((p) => [p.id, p]));
    const childrenMap = new Map<string | null, KnowledgePoint[]>();
    for (const kp of points) {
      const pid = kp.parentId && byId.has(kp.parentId) ? kp.parentId : null;
      const list = childrenMap.get(pid) ?? [];
      list.push(kp);
      childrenMap.set(pid, list);
    }

    const rows: TreeRow[] = [];
    const visited = new Set<string>();

    function walk(parentId: string | null, depth: number) {
      const list = childrenMap.get(parentId) ?? [];
      for (const kp of list) {
        if (visited.has(kp.id)) continue;
        visited.add(kp.id);
        const kids = childrenMap.get(kp.id) ?? [];
        const fcCount = cardCountByKp.get(kp.id) ?? 0;
        const status = classifyMasteryStatus(kp, fcCount);
        const accuracy = kp.attemptCount > 0 ? Math.round((kp.correctCount / kp.attemptCount) * 100) : 0;
        rows.push({
          kp,
          depth,
          hasChildren: kids.length > 0,
          childrenCount: kids.length,
          status,
          flashcardCount: fcCount,
          accuracy
        });
        if (!collapsedIds.has(kp.id)) {
          walk(kp.id, depth + 1);
        }
      }
    }

    walk(null, 0);
    // Fallback for any disconnected cycle edge
    for (const kp of points) {
      if (!visited.has(kp.id)) {
        const fcCount = cardCountByKp.get(kp.id) ?? 0;
        rows.push({
          kp,
          depth: 0,
          hasChildren: false,
          childrenCount: 0,
          status: classifyMasteryStatus(kp, fcCount),
          flashcardCount: fcCount,
          accuracy: kp.attemptCount > 0 ? Math.round((kp.correctCount / kp.attemptCount) * 100) : 0
        });
      }
    }
    return rows;
  });

  let filteredRows = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return allTreeRows.filter((row) => {
      if (statusFilter === 'weak_all') {
        if (row.kp.masteryScore >= 75) return false;
      } else if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.kp.name.toLowerCase().includes(q) ||
        row.kp.description.toLowerCase().includes(q)
      );
    });
  });

  // Pure SVG hierarchy graph layout
  let graphLayout = $derived.by(() => {
    const byId = new Map(points.map((p) => [p.id, p]));
    const depthMap = new Map<string, number>();

    function computeDepth(kp: KnowledgePoint, seen = new Set<string>()): number {
      if (depthMap.has(kp.id)) return depthMap.get(kp.id)!;
      if (!kp.parentId || !byId.has(kp.parentId) || seen.has(kp.id)) {
        depthMap.set(kp.id, 0);
        return 0;
      }
      seen.add(kp.id);
      const d = computeDepth(byId.get(kp.parentId)!, seen) + 1;
      depthMap.set(kp.id, d);
      return d;
    }

    const columns = new Map<number, KnowledgePoint[]>();
    for (const kp of points) {
      const d = computeDepth(kp);
      const arr = columns.get(d) ?? [];
      arr.push(kp);
      columns.set(d, arr);
    }

    const colKeys = Array.from(columns.keys()).sort((a, b) => a - b);
    const nodeW = 152;
    const nodeH = 54;
    const colGap = 56;
    const rowGap = 18;
    const padX = 24;
    const padY = 22;

    const maxRows = Math.max(1, ...Array.from(columns.values()).map((a) => a.length));
    const width = Math.max(540, padX * 2 + colKeys.length * nodeW + Math.max(0, colKeys.length - 1) * colGap);
    const height = Math.max(180, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);

    const nodes: GraphNode[] = [];
    const posMap = new Map<string, { x: number; y: number }>();

    colKeys.forEach((level, colIdx) => {
      const colItems = columns.get(level) ?? [];
      const colTotalH = colItems.length * nodeH + Math.max(0, colItems.length - 1) * rowGap;
      const startY = (height - colTotalH) / 2;
      const x = padX + colIdx * (nodeW + colGap);

      colItems.forEach((kp, rowIdx) => {
        const y = startY + rowIdx * (nodeH + rowGap);
        posMap.set(kp.id, { x, y });
        nodes.push({
          id: kp.id,
          name: kp.name,
          score: kp.masteryScore,
          status: classifyMasteryStatus(kp, cardCountByKp.get(kp.id) ?? 0),
          x,
          y,
          level
        });
      });
    });

    const edges: GraphEdge[] = [];
    for (const kp of points) {
      if (!kp.parentId) continue;
      const pPos = posMap.get(kp.parentId);
      const cPos = posMap.get(kp.id);
      if (!pPos || !cPos) continue;
      edges.push({
        x1: pPos.x + nodeW,
        y1: pPos.y + nodeH / 2,
        x2: cPos.x,
        y2: cPos.y + nodeH / 2
      });
    }

    return { nodes, edges, width, height, nodeW, nodeH };
  });

  // Compute excluded ancestor/descendant IDs when editing parent
  let invalidParentIds = $derived.by(() => {
    if (!editingPoint) return new Set<string>();
    const bad = new Set<string>([editingPoint.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const kp of points) {
        if (kp.parentId && bad.has(kp.parentId) && !bad.has(kp.id)) {
          bad.add(kp.id);
          changed = true;
        }
      }
    }
    return bad;
  });

  function statusLabel(status: KnowledgeMasteryLevel): string {
    if (status === 'mastered') return '已掌握';
    if (status === 'learning') return '学习中';
    if (status === 'weak') return '薄弱';
    return '未开始';
  }

  function statusColorVar(status: KnowledgeMasteryLevel): string {
    if (status === 'mastered') return 'var(--success)';
    if (status === 'learning') return 'var(--green-500)';
    if (status === 'weak') return 'var(--danger)';
    return 'var(--ink-3)';
  }

  function toggleCollapse(id: string) {
    const next = new Set(collapsedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    collapsedIds = next;
  }

  function toggleDetail(id: string) {
    const next = new Set(expandedDetailIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedDetailIds = next;
  }

  function focusNode(id: string) {
    highlightedId = id;
    const next = new Set(expandedDetailIds);
    next.add(id);
    expandedDetailIds = next;
    // Uncollapse ancestors if needed
    const nextCol = new Set(collapsedIds);
    const byId = new Map(points.map((p) => [p.id, p]));
    let cur = byId.get(id)?.parentId ?? null;
    let guard = 0;
    while (cur && guard < 32) {
      nextCol.delete(cur);
      cur = byId.get(cur)?.parentId ?? null;
      guard++;
    }
    collapsedIds = nextCol;
  }

  function openCreateModal(defaultParentId = '') {
    editingPoint = null;
    formName = '';
    formParentId = defaultParentId;
    formDescription = '';
    formScore = 0;
    formError = '';
    showModal = true;
  }

  function openEditModal(kp: KnowledgePoint) {
    editingPoint = kp;
    formName = kp.name;
    formParentId = kp.parentId ?? '';
    formDescription = kp.description;
    formScore = kp.masteryScore;
    formError = '';
    showModal = true;
  }

  async function handleSubmitForm(e: SubmitEvent) {
    e.preventDefault();
    const name = formName.trim();
    if (!name) {
      formError = '请输入知识点名称';
      return;
    }
    savingForm = true;
    formError = '';
    try {
      if (editingPoint) {
        await updateKnowledgePoint(editingPoint.id, {
          name,
          parentId: formParentId || null,
          description: formDescription.trim(),
          masteryScore: formScore
        });
        feedback = `已更新知识点「${name}」。`;
      } else {
        await createKnowledgePoint({
          spaceId,
          name,
          parentId: formParentId || null,
          description: formDescription.trim(),
          masteryScore: formScore
        });
        feedback = `已新建知识点「${name}」。`;
      }
      showModal = false;
      await refresh();
    } catch (err) {
      formError = err instanceof Error ? err.message : '保存失败';
    } finally {
      savingForm = false;
    }
  }

  async function handleRecalculate() {
    if (recalculating) return;
    recalculating = true;
    errorMsg = '';
    try {
      const res = await recalculateSpaceMastery(spaceId);
      feedback = `掌握度已重新校准：当前共 ${res.totalCount} 个知识点，综合掌握度 ${res.overallMastery}%（已掌握 ${res.masteredCount}，薄弱 ${res.weakCount}）。`;
      await refresh();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '重新计算失败';
    } finally {
      recalculating = false;
    }
  }

  async function handleQuickAttempt(kp: KnowledgePoint, correct: boolean) {
    errorMsg = '';
    try {
      const updated = await recordKnowledgeAttempt(kp.id, correct);
      if (updated) {
        feedback = `已为「${kp.name}」记录 1 次${correct ? '答对' : '答错'}，当前掌握度 ${updated.masteryScore}%。`;
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '记录失败';
    }
  }

  async function handleDelete(kp: KnowledgePoint) {
    errorMsg = '';
    try {
      await deleteKnowledgePoint(kp.id);
      confirmingDeleteId = null;
      feedback = `已将知识点「${kp.name}」移入回收站。`;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '删除失败';
    }
  }

  function truncate(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }
</script>

<div class="knowledge-tab" data-tour="space-knowledge">
  {#if embedded}
    <div class="embedded-head" data-tour="space-knowledge-mastery">
      <div>
        <h2 class="section-title">章节知识</h2>
        {#if loading}
          <p class="section-desc">正在加载知识点…</p>
        {:else if summary.total === 0}
          <p class="section-desc">还没有知识点。先建几个章节或主题，练习与错题会自动沉淀到这里。</p>
        {:else}
          <p class="section-desc">
            共 {summary.total} 个知识点 · 已掌握 {summary.mastered} · 学习中 {summary.learning} · 薄弱 {summary.weak} · 未开始 {summary.unstarted}
          </p>
        {/if}
      </div>
      <div class="banner-actions">
        {#if points.length > 0}
          <button
            type="button"
            class="btn btn-sm"
            disabled={recalculating}
            onclick={handleRecalculate}
          >
            <Icon name="sync" size={14} />
            {recalculating ? '计算中…' : '重算掌握度'}
          </button>
        {/if}
        <button type="button" class="btn btn-primary btn-sm" onclick={() => openCreateModal('')}>
          <Icon name="plus" size={15} />
          新建知识点
        </button>
      </div>
    </div>
  {:else if loading || summary.total > 0}
    <!-- 综合掌握度仪表横幅 -->
    <section class="mastery-banner tile-card" aria-label="课程知识掌握度概览" data-tour="space-knowledge-mastery">
      <div class="banner-left">
        <div class="ring-wrap" aria-label="综合掌握度 {summary.overall}%">
          <svg viewBox="0 0 88 88" class="mastery-ring" aria-hidden="true">
            <circle cx="44" cy="44" r="36" fill="none" stroke="var(--ring-track)" stroke-width="8" />
            <circle
              cx="44"
              cy="44"
              r="36"
              fill="none"
              stroke={summary.overall >= 85 ? 'var(--success)' : summary.overall >= 60 ? 'var(--green-500)' : 'var(--brass)'}
              stroke-width="8"
              stroke-linecap="round"
              stroke-dasharray={2 * Math.PI * 36}
              stroke-dashoffset={2 * Math.PI * 36 * (1 - summary.overall / 100)}
              transform="rotate(-90 44 44)"
            />
          </svg>
          <div class="ring-center">
            <strong>{summary.overall}%</strong>
            <span>掌握度</span>
          </div>
        </div>

        <div class="banner-stats">
          <h2 class="section-title">知识图谱与掌握度</h2>
          <p class="section-desc">
            共 {summary.total} 个知识点，融合练习正确率与关联闪卡 FSRS 稳定性自动计算。
          </p>
          <div class="mini-counts">
            <span class="mc is-mastered">已掌握 {summary.mastered}</span>
            <span class="mc is-learning">学习中 {summary.learning}</span>
            <span class="mc is-weak">薄弱 {summary.weak}</span>
            <span class="mc is-unstarted">未开始 {summary.unstarted}</span>
          </div>
        </div>
      </div>

      <div class="banner-actions">
        <button
          type="button"
          class="btn btn-sm"
          disabled={recalculating || points.length === 0}
          onclick={handleRecalculate}
        >
          <Icon name="sync" size={14} />
          {recalculating ? '计算中…' : '重算掌握度'}
        </button>
        <button type="button" class="btn btn-primary btn-sm" onclick={() => openCreateModal('')}>
          <Icon name="plus" size={15} />
          新建知识点
        </button>
      </div>
    </section>
  {/if}

  {#if feedback}
    <div class="alert alert-success" role="status">
      <span>{feedback}</span>
      <button type="button" class="dismiss-btn" onclick={() => (feedback = '')} aria-label="关闭提示">
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}
  {#if errorMsg}
    <div class="alert alert-error" role="alert">{errorMsg}</div>
  {/if}
  {#if kpTargetMessage}
    <div class="alert alert-error target-alert" role="alert">{kpTargetMessage}</div>
  {/if}

  <!-- 纯 SVG 知识层级关系与掌握度分布图 -->
  {#if points.length > 0}
    <section class="graph-card tile-card" aria-label="知识点可视化图表" data-tour="space-knowledge-graph">
      <div class="graph-head">
        <div>
          <h3 class="card-subtitle">可视化视图</h3>
          <p class="card-hint">点击节点可在下方展开详情；颜色代表掌握度状态</p>
        </div>
        <div class="mode-switch" role="tablist" aria-label="图表视图切换">
          <button
            type="button"
            role="tab"
            aria-selected={chartMode === 'graph'}
            class="mode-btn"
            class:is-active={chartMode === 'graph'}
            onclick={() => (chartMode = 'graph')}
          >
            层级关系图
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={chartMode === 'bars'}
            class="mode-btn"
            class:is-active={chartMode === 'bars'}
            onclick={() => (chartMode = 'bars')}
          >
            掌握度分布
          </button>
        </div>
      </div>

      {#if chartMode === 'graph'}
        <div class="svg-scroll">
          <svg
            viewBox="0 0 {graphLayout.width} {graphLayout.height}"
            width={graphLayout.width}
            height={graphLayout.height}
            class="hierarchy-svg"
            role="img"
            aria-label="课程知识点层级关系图"
          >
            {#each graphLayout.edges as edge}
              {@const midX = (edge.x1 + edge.x2) / 2}
              <path
                d="M {edge.x1} {edge.y1} C {midX} {edge.y1}, {midX} {edge.y2}, {edge.x2} {edge.y2}"
                fill="none"
                stroke="var(--rule-strong)"
                stroke-width="1.6"
              />
            {/each}

            {#each graphLayout.nodes as node (node.id)}
              {@const isSelected = highlightedId === node.id}
              {@const color = statusColorVar(node.status)}
              <g
                class="svg-node"
                transform="translate({node.x}, {node.y})"
                role="button"
                tabindex="0"
                aria-label="{node.name}，掌握度 {node.score}%"
                onclick={() => focusNode(node.id)}
                onkeydown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    focusNode(node.id);
                  }
                }}
              >
                <rect
                  width={graphLayout.nodeW}
                  height={graphLayout.nodeH}
                  rx="11"
                  fill="var(--card)"
                  stroke={isSelected ? 'var(--green-700)' : 'var(--rule)'}
                  stroke-width={isSelected ? 2.2 : 1.2}
                />
                <rect x="0" y="0" width="5" height={graphLayout.nodeH} rx="2.5" fill={color} />
                <text x="14" y="22" font-size="12.5" font-weight="600" fill="var(--ink)">
                  {truncate(node.name, 10)}
                </text>
                <text x="14" y="40" font-size="11" fill="var(--ink-3)">
                  {statusLabel(node.status)}
                </text>
                <text
                  x={graphLayout.nodeW - 12}
                  y="40"
                  text-anchor="end"
                  font-size="11.5"
                  font-weight="700"
                  fill={color}
                >
                  {node.score}%
                </text>
                <rect
                  x="14"
                  y="45"
                  width={graphLayout.nodeW - 26}
                  height="3.5"
                  rx="2"
                  fill="var(--ring-track)"
                />
                <rect
                  x="14"
                  y="45"
                  width={((graphLayout.nodeW - 26) * node.score) / 100}
                  height="3.5"
                  rx="2"
                  fill={color}
                />
              </g>
            {/each}
          </svg>
        </div>
      {:else}
        {@const barList = [...points].sort((a, b) => a.masteryScore - b.masteryScore)}
        {@const barH = 30}
        {@const chartH = Math.max(120, barList.length * barH + 20)}
        <div class="svg-scroll">
          <svg
            viewBox="0 0 640 {chartH}"
            class="bars-svg"
            role="img"
            aria-label="各知识点掌握度分布条形图"
          >
            <!-- 75% weak threshold line -->
            <line
              x1={180 + 380 * 0.75}
              y1="6"
              x2={180 + 380 * 0.75}
              y2={chartH - 10}
              stroke="var(--brass)"
              stroke-dasharray="4 4"
              stroke-width="1.2"
            />
            {#each barList as kp, i (kp.id)}
              {@const st = classifyMasteryStatus(kp, cardCountByKp.get(kp.id) ?? 0)}
              {@const color = statusColorVar(st)}
              {@const y = 12 + i * barH}
              <g
                class="svg-node"
                role="button"
                tabindex="0"
                onclick={() => focusNode(kp.id)}
                onkeydown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    focusNode(kp.id);
                  }
                }}
              >
                <text x="170" y={y + 15} text-anchor="end" font-size="12" fill="var(--ink)">
                  {truncate(kp.name, 13)}
                </text>
                <rect x="180" y={y + 4} width="380" height="14" rx="7" fill="var(--ring-track)" />
                <rect
                  x="180"
                  y={y + 4}
                  width={Math.max(4, (380 * kp.masteryScore) / 100)}
                  height="14"
                  rx="7"
                  fill={color}
                />
                <text x="572" y={y + 15} font-size="12" font-weight="600" fill={color}>
                  {kp.masteryScore}%
                </text>
              </g>
            {/each}
          </svg>
        </div>
      {/if}
    </section>
  {/if}

  <!-- 筛选与树形列表 -->
  {#if points.length > 0}
  <div class="list-toolbar" data-tour="space-knowledge-list">
    <div class="filter-chips" role="group" aria-label="按掌握度筛选知识点">
      <button
        type="button"
        class="filter-chip"
        class:is-active={statusFilter === 'all'}
        onclick={() => (statusFilter = 'all')}
      >
        全部 ({summary.total})
      </button>
      <button
        type="button"
        class="filter-chip"
        class:is-active={statusFilter === 'weak_all'}
        onclick={() => (statusFilter = statusFilter === 'weak_all' ? 'all' : 'weak_all')}
      >
        薄弱待补 (&lt;75%)
      </button>
      <button
        type="button"
        class="filter-chip"
        class:is-active={statusFilter === 'mastered'}
        onclick={() => (statusFilter = statusFilter === 'mastered' ? 'all' : 'mastered')}
      >
        已掌握 ({summary.mastered})
      </button>
      <button
        type="button"
        class="filter-chip"
        class:is-active={statusFilter === 'learning'}
        onclick={() => (statusFilter = statusFilter === 'learning' ? 'all' : 'learning')}
      >
        学习中 ({summary.learning})
      </button>
      <button
        type="button"
        class="filter-chip"
        class:is-active={statusFilter === 'unstarted'}
        onclick={() => (statusFilter = statusFilter === 'unstarted' ? 'all' : 'unstarted')}
      >
        未开始 ({summary.unstarted})
      </button>
    </div>

    <div class="search-wrap">
      <span class="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
      <input
        type="search"
        class="search-input"
        placeholder="搜索知识点名称或描述…"
        bind:value={search}
        aria-label="搜索知识点"
      />
    </div>
  </div>
  {/if}

  {#if loading}
    <div class="empty-box">正在加载知识点…</div>
  {:else if points.length === 0}
    {#if !embedded}
      <div class="empty-box tile-card">
        <p class="empty-title">还没有搭建课程知识图谱</p>
        <p class="empty-sub">按章节或主题建立父子层级知识点，后续练习、错题与闪卡将自动沉淀到这里形成掌握度画像。</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary btn-sm" onclick={() => openCreateModal('')}>
            <Icon name="plus" size={15} />
            新建知识点
          </button>
        </div>
      </div>
    {/if}
  {:else if filteredRows.length === 0}
    <div class="empty-box tile-card">
      <p class="empty-title">当前筛选条件下没有匹配的知识点</p>
      <button
        type="button"
        class="btn btn-sm"
        onclick={() => {
          statusFilter = 'all';
          search = '';
        }}
      ><Icon name="columns" size={16} />
        显示全部知识点
      </button>
    </div>
  {:else}
    <ul class="kp-tree">
      {#each filteredRows as row (row.kp.id)}
        {@const isDetailOpen = expandedDetailIds.has(row.kp.id)}
        {@const isCollapsed = collapsedIds.has(row.kp.id)}
        {@const isHighlight = highlightedId === row.kp.id}
        <li
          class="kp-item tile-card"
          class:is-highlight={isHighlight}
          data-kp-id={row.kp.id}
          style="--depth: {Math.min(row.depth, 5)}"
        >
          <div class="kp-row">
            <div class="kp-left">
              {#if row.hasChildren}
                <button
                  type="button"
                  class="tree-toggle"
                  aria-label={isCollapsed ? '展开子节点' : '折叠子节点'}
                  onclick={() => toggleCollapse(row.kp.id)}
                >
                  <Icon name={isCollapsed ? 'chevron-down' : 'chevron-up'} size={14} />
                </button>
              {:else}
                <span class="tree-dot" aria-hidden="true"></span>
              {/if}

              <button
                type="button"
                class="kp-name-btn"
                onclick={() => toggleDetail(row.kp.id)}
              >
                <span class="level-tag">L{row.kp.level}</span>
                <span class="kp-name">{row.kp.name}</span>
                {#if row.childrenCount > 0}
                  <span class="kid-count">{row.childrenCount} 子项</span>
                {/if}
              </button>
            </div>

            <div class="kp-right">
              <div class="score-bar-wrap" title="掌握度 {row.kp.masteryScore}%">
                <div class="score-bar-track">
                  <div
                    class="score-bar-fill is-{row.status}"
                    style="width: {row.kp.masteryScore}%"
                  ></div>
                </div>
                <span class="score-val is-{row.status}">{row.kp.masteryScore}%</span>
              </div>

              <span class="status-pill is-{row.status}">{statusLabel(row.status)}</span>

              <div class="kp-actions">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  title="添加子知识点"
                  onclick={() => openCreateModal(row.kp.id)}
                ><Icon name="plus" size={16} />
                  子项
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  onclick={() => openEditModal(row.kp)}
                >
                  编辑
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label={isDetailOpen ? '收起详情' : '展开详情'}
                  onclick={() => toggleDetail(row.kp.id)}
                >
                  <Icon name={isDetailOpen ? 'chevron-up' : 'chevron-down'} size={15} />
                </button>
              </div>
            </div>
          </div>

          {#if isDetailOpen}
            <div class="kp-detail">
              {#if row.kp.description}
                <p class="kp-desc">{row.kp.description}</p>
              {:else}
                <p class="kp-desc is-empty">暂无知识点说明，可点击“编辑”补充核心定义或易错要点。</p>
              {/if}

              <div class="kp-metrics">
                <div class="metric-box">
                  <span class="metric-label">练习尝试</span>
                  <strong>{row.kp.attemptCount}</strong>
                </div>
                <div class="metric-box">
                  <span class="metric-label">累计答对</span>
                  <strong>{row.kp.correctCount}</strong>
                </div>
                <div class="metric-box">
                  <span class="metric-label">历史正确率</span>
                  <strong>{row.kp.attemptCount > 0 ? `${row.accuracy}%` : '—'}</strong>
                </div>
                <div class="metric-box">
                  <span class="metric-label">关联闪卡</span>
                  <strong>{row.flashcardCount}</strong>
                </div>
              </div>

              <div class="detail-footer">
                <div class="quick-attempt">
                  <span class="qa-label">记录自测：</span>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() => handleQuickAttempt(row.kp, true)}
                  >
                    <Icon name="check" size={13} />
                    答对 +1
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() => handleQuickAttempt(row.kp, false)}
                  >
                    <Icon name="close" size={13} />
                    答错 +1
                  </button>
                </div>

                <div>
                  {#if confirmingDeleteId === row.kp.id}
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      onclick={() => handleDelete(row.kp)}
                    ><Icon name="trash" size={16} />
                      确认软删
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      onclick={() => (confirmingDeleteId = null)}
                    >
                      取消
                    </button>
                  {:else}
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm danger-link"
                      onclick={() => (confirmingDeleteId = row.kp.id)}
                    >
                      <Icon name="trash" size={13} />
                      移入回收站
                    </button>
                  {/if}
                </div>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<!-- 新建/编辑知识点弹窗 -->
{#if showModal}
  <div class="modal-backdrop">
    <button
      type="button"
      class="backdrop-hit"
      aria-label="关闭弹窗"
      onclick={() => (showModal = false)}
    ></button>
    <div class="modal-panel tile-card" role="dialog" aria-modal="true" aria-labelledby="kp-modal-title">
      <div class="modal-head">
        <h3 id="kp-modal-title">{editingPoint ? '编辑知识点' : '新建知识点'}</h3>
        <button type="button" class="icon-btn" aria-label="关闭" onclick={() => (showModal = false)}>
          <Icon name="close" size={17} />
        </button>
      </div>

      <form class="kp-form" onsubmit={handleSubmitForm}>
        <div class="form-field">
          <label for="kp-name">知识点名称 <span class="req">*</span></label>
          <input
            id="kp-name"
            type="text"
            class="field-input"
            placeholder="例如：拉格朗日中值定理、非谓语动词、红黑树旋转"
            bind:value={formName}
            required
          />
        </div>

        <div class="form-field">
          <label for="kp-parent">所属父知识点（可选）</label>
          <select id="kp-parent" class="field-select" bind:value={formParentId}>
            <option value="">无（作为一级知识点）</option>
            {#each points as cand (cand.id)}
              {#if !invalidParentIds.has(cand.id)}
                <option value={cand.id}>{'　'.repeat(Math.max(0, cand.level - 1))}L{cand.level} · {cand.name}</option>
              {/if}
            {/each}
          </select>
        </div>

        <div class="form-field">
          <label for="kp-score">当前掌握度评估（{formScore}%）</label>
          <div class="range-row">
            <input
              id="kp-score"
              type="range"
              min="0"
              max="100"
              step="5"
              bind:value={formScore}
            />
            <span class="range-val">{formScore}%</span>
          </div>
        </div>

        <div class="form-field">
          <label for="kp-desc">核心要点与易错说明（可选）</label>
          <textarea
            id="kp-desc"
            class="field-textarea"
            rows="3"
            placeholder="记录核心定义、公式条件或常见陷阱…"
            bind:value={formDescription}
          ></textarea>
        </div>

        {#if formError}
          <div class="alert alert-error" role="alert">{formError}</div>
        {/if}

        <div class="modal-foot">
          <button type="button" class="btn btn-sm" onclick={() => (showModal = false)}>取消</button>
          <button type="submit" class="btn btn-primary btn-sm" disabled={savingForm}><Icon name="check" size={16} />
            {savingForm ? '保存中…' : editingPoint ? '保存修改' : '确认创建'}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .knowledge-tab {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .embedded-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding: 2px 2px 0;
  }

  .embedded-head .section-desc {
    margin: 4px 0 0;
  }

  .mastery-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    flex-wrap: wrap;
  }

  .banner-left {
    display: flex;
    align-items: center;
    gap: 18px;
    flex-wrap: wrap;
  }

  .ring-wrap {
    position: relative;
    width: 82px;
    height: 82px;
    flex-shrink: 0;
  }

  .mastery-ring {
    width: 82px;
    height: 82px;
    display: block;
  }

  .ring-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.1;
  }

  .ring-center strong {
    font-size: 18px;
    font-weight: 700;
    color: var(--ink);
  }

  .ring-center span {
    font-size: 11px;
    color: var(--ink-3);
    margin-top: 2px;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .mini-counts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .mc {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .mc.is-mastered {
    background: var(--success-wash);
    color: var(--success);
  }

  .mc.is-learning {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .mc.is-weak {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .mc.is-unstarted {
    background: var(--paper-2);
    color: var(--ink-3);
  }

  .banner-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .dismiss-btn {
    color: var(--ink-3);
    display: inline-flex;
    padding: 4px;
    border-radius: 6px;
  }

  .graph-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .graph-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .card-subtitle {
    margin: 0;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .card-hint {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .mode-switch {
    display: inline-flex;
    padding: 3px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .mode-btn {
    padding: 4px 12px;
    border-radius: 7px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .mode-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
    box-shadow: var(--shadow);
  }

  .svg-scroll {
    overflow-x: auto;
    padding-bottom: 4px;
  }

  .hierarchy-svg {
    display: block;
    min-width: 100%;
  }

  .bars-svg {
    display: block;
    width: 100%;
    max-width: 680px;
  }

  .svg-node {
    cursor: pointer;
  }

  .svg-node:hover rect:first-child {
    stroke: var(--green-700);
  }

  .list-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .filter-chip {
    padding: 5px 12px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 500;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .search-wrap {
    position: relative;
    min-width: 200px;
    flex: 0 1 260px;
  }

  .search-icon {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 7px 12px 7px 34px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
  }

  .kp-tree {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .kp-item {
    margin-left: calc(var(--depth, 0) * 20px);
    padding: 13px 16px;
    transition: border-color var(--duration-fast) ease;
  }

  .kp-item.is-highlight {
    border-color: var(--green-700);
    box-shadow: 0 0 0 2px var(--green-wash);
  }

  .kp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .kp-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  .tree-toggle {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--ink-2);
    background: var(--paper-2);
    flex-shrink: 0;
  }

  .tree-toggle:hover {
    background: var(--green-wash);
    color: var(--ink);
  }

  .tree-dot {
    width: 8px;
    height: 8px;
    margin: 0 8px;
    border-radius: 50%;
    background: var(--rule-strong);
    flex-shrink: 0;
  }

  .kp-name-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    text-align: left;
  }

  .level-tag {
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-size: 11px;
    font-family: var(--font-mono);
    color: var(--ink-3);
  }

  .kp-name {
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }

  .kp-name-btn:hover .kp-name {
    color: var(--green-700);
  }

  .kid-count {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .kp-right {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .score-bar-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .score-bar-track {
    width: 84px;
    height: 6px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .score-bar-fill {
    height: 100%;
    border-radius: 99px;
  }

  .score-bar-fill.is-mastered {
    background: var(--success);
  }
  .score-bar-fill.is-learning {
    background: var(--green-500);
  }
  .score-bar-fill.is-weak {
    background: var(--danger);
  }
  .score-bar-fill.is-unstarted {
    background: var(--ink-3);
  }

  .score-val {
    font-size: 12.5px;
    font-weight: 700;
    min-width: 34px;
    text-align: right;
  }

  .score-val.is-mastered {
    color: var(--success);
  }
  .score-val.is-learning {
    color: var(--green-700);
  }
  .score-val.is-weak {
    color: var(--danger);
  }
  .score-val.is-unstarted {
    color: var(--ink-3);
  }

  .status-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
  }

  .status-pill.is-mastered {
    background: var(--success-wash);
    color: var(--success);
  }
  .status-pill.is-learning {
    background: var(--green-wash);
    color: var(--green-800);
  }
  .status-pill.is-weak {
    background: var(--danger-wash);
    color: var(--danger);
  }
  .status-pill.is-unstarted {
    background: var(--paper-2);
    color: var(--ink-3);
  }

  .kp-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .kp-detail {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .kp-desc {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.6;
    white-space: pre-wrap;
  }

  .kp-desc.is-empty {
    color: var(--ink-3);
    font-style: italic;
  }

  .kp-metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }

  .metric-box {
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .metric-label {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .metric-box strong {
    font-size: 15px;
    color: var(--ink);
  }

  .detail-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .quick-attempt {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .qa-label {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .danger-link {
    color: var(--danger);
  }

  .empty-box {
    text-align: center;
    padding: 36px 20px;
    color: var(--ink-2);
  }

  .empty-title {
    margin: 0;
    font-size: 15.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-sub {
    margin: 6px auto 0;
    max-width: 440px;
    font-size: 13px;
    color: var(--ink-3);
  }

  .empty-actions {
    margin-top: 16px;
  }

  /* Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .backdrop-hit {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
  }

  .modal-panel {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 480px;
    box-shadow: var(--shadow-card);
    text-align: left;
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
  }

  .modal-head h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    color: var(--ink);
  }

  .kp-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .form-field label {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .req {
    color: var(--danger);
  }

  .range-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .range-row input {
    flex: 1;
    accent-color: var(--green-700);
  }

  .range-val {
    font-size: 13px;
    font-weight: 600;
    min-width: 40px;
    text-align: right;
  }

  .modal-foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 6px;
  }

  @media (max-width: 720px) {
    .kp-item {
      margin-left: calc(var(--depth, 0) * 10px);
    }

    .kp-metrics {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
