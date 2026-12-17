<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import Icon from '../Icon.svelte';
  import { liquid } from './liquid';

  let { value = $bindable(''), label, ...rest }: HTMLInputAttributes & { value?: string; label: string } = $props();
</script>

<label class="search" use:liquid={{ bezel: 14, refraction: 20, blur: 3 }}>
  <Icon name="search" size={16} />
  <span class="sr-only">{label}</span>
  <input type="search" bind:value {...rest} />
</label>

<style>
  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    color: var(--ink-2);
    cursor: text;
  }
  .search:focus-within { box-shadow: 0 0 0 2px var(--color-cyan, #2b8cff), var(--lg-shadow); }
  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: none;
    font: inherit;
    font-size: 15px;
    color: var(--ink);
  }
  input::placeholder { color: var(--ink-3); }
</style>
