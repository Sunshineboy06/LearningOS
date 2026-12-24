import '@fontsource-variable/nunito/wght.css';
import '@fontsource-variable/noto-sans-sc/wght.css';
import '/src/styles/tokens.css';
import '/src/styles/material.css';
import { mount } from 'svelte';
import IceAuthorizationCard from '/src/components/ice/host/IceAuthorizationCard.svelte';

const variant = new URLSearchParams(location.search).get('case') || 'create';
const cases = {
  create: {
    request: {
      capability: 'files.request_permission',
      title: '确认文件操作',
      params: {
        operation: 'create',
        path: '高数笔记-极限.md',
        purpose: '整理复习提纲',
        preview: '# 极限：从直观到 ε-δ\n\n## 一、为什么要重新定义极限\n“无限靠近”是一个直觉说法，但它无法判断一个函数是否真的无限靠近某个值。\n\n## 二、ε-δ 定义\n对任意 ε > 0，存在 δ > 0，当 0 < |x - x0| < δ 时，有 |f(x) - A| < ε。\n\n## 三、常见误区\n把 δ 当成固定值，或者只在 x 接近 x0 的一侧讨论。\n\n## 四、例题\n证明 lim(x→2) (3x - 1) = 5。\n\n## 五、小结\nε 决定精度，δ 回应精度，二者是“挑战—回应”的关系。',
        chars: 1840
      }
    },
    label: '请求生成或修改文件授权',
    embedded: false
  },
  delete: {
    request: {
      capability: 'files.delete',
      title: '确认删除文件',
      params: { path: '旧版讲义.pdf', preview: '二进制文档 旧版讲义.pdf（245760 字节）' }
    },
    label: '删除工作区文件（可撤销）',
    embedded: false
  },
  install: {
    request: {
      capability: 'deps.install',
      title: '确认安装依赖',
      params: {
        manager: 'npm',
        package: 'katex',
        purpose: '渲染数学公式',
        scope: '仅安装到 Ice 独立依赖目录，不修改系统环境',
        command: 'npm install --ignore-scripts --no-audit --no-fund katex'
      }
    },
    label: '经用户确认后安装 npm 或 pip 包',
    embedded: false
  },
  embedded: {
    request: {
      capability: 'files.request_permission',
      title: '确认文件操作',
      params: {
        operation: 'create',
        path: '高数笔记-极限.md',
        purpose: '整理复习提纲',
        preview: '# 极限：从直观到 ε-δ\n\n## 一、为什么要重新定义极限\n“无限靠近”是一个直觉说法。',
        chars: 1840
      }
    },
    label: '请求生成或修改文件授权',
    embedded: true
  }
};
const selected = cases[variant] || cases.create;
if (selected.embedded) document.body.classList.add('embedded');
mount(IceAuthorizationCard, {
  target: document.getElementById('app'),
  props: {
    request: selected.request,
    capabilityLabel: selected.label,
    embedded: selected.embedded,
    onDecision: () => {}
  }
});
