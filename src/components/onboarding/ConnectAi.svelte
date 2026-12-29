<script lang="ts">
  import { onMount } from 'svelte';
  import { aiConfigured, onProvidersChanged } from '../../lib';
  import { iceCue } from '../../iceVoiceEvents';
  import AiSetup from '../settings/AiSetup.svelte';

  let { onClose }: { onClose: () => void } = $props();
  let dialog: HTMLDialogElement;
  let ready = $state(aiConfigured());
  onMount(() => {
    dialog.showModal();
    if (!ready) iceCue('start_09');
    const unsubscribe = onProvidersChanged(() => { ready = aiConfigured(); });
    return () => {
      unsubscribe();
      dialog.close();
    };
  });
</script>

<dialog bind:this={dialog} aria-labelledby="connect-ai-title" onclose={onClose}>
  <h2 id="connect-ai-title">{ready ? 'AI 已配置' : '连接 AI'}</h2>
  <p>{ready ? '返回原页后就可以试着提问了。' : '连接后可以提问和出题。暂时跳过也能继续学习。'}</p>
  <AiSetup onSaved={() => { ready = aiConfigured(); }} />
  <footer>
    <button type="button" class="btn" class:btn-primary={ready} onclick={() => { if (!ready) iceCue('start_10'); dialog.close(); }}>
      {ready ? '继续学习' : '暂时不用'}
    </button>
  </footer>
</dialog>

<style>
  dialog { margin:auto; width:min(580px, 94vw); max-height:85vh; padding:24px;
    border:1px solid var(--rule); border-radius:20px; color:var(--ink); background:var(--paper); }
  dialog::backdrop { background:rgb(15 28 45 / 36%); }
  h2 { font-size:21px; margin:0; }
  p { color:var(--ink-2); margin:8px 0 18px; }
  footer { display:flex; justify-content:flex-end; margin-top:16px; }
</style>
