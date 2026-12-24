<script lang="ts">
  export type IconName =
    | 'more'
    | 'today'
    | 'folder'
    | 'library'
    | 'words'
    | 'review'
    | 'settings'
    | 'volume'
    | 'bookmark'
    | 'bookmark-filled'
    | 'close'
    | 'back'
    | 'play'
    | 'pause'
    | 'stop'
    | 'plus'
    | 'minus'
    | 'upload'
    | 'search'
    | 'trash'
    | 'chevron-down'
    | 'chevron-up'
    | 'eye'
    | 'eye-off'
    | 'sparkles'
    | 'copy'
    | 'check'
    | 'external'
    | 'translate'
    | 'compass'
    | 'user'
    | 'sync'
    | 'spaces'
    | 'timeline'
    | 'analytics'
    | 'bell'
    | 'convert'
    | 'command'
    | 'panel-left'
    | 'panel-right'
    | 'columns'
    | 'rotate'
    | 'pin'
    | 'archive'
    | 'brain'
    | 'calendar'
    | 'award'
    | 'keyboard'
    | 'english'
    | 'exam'
    | 'footprints'
    | 'lesson'
    | 'mic'
    | 'pen'
    | 'question'
    | 'note'
    | 'image'
    | 'headphones'
    | 'lock'
    | 'clock'
    | 'alert';

  interface Props {
    name: IconName;
    size?: number;
  }

  let { name, size = 18 }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if name === 'more'}
    {#each [5, 12, 19] as x}
      <circle cx={x} cy="12" r="1.6" fill="currentColor" stroke="none" />
    {/each}
  {:else if name === 'today'}
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
  {:else if name === 'folder'}
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  {:else if name === 'library'}
    <path d="M4 5h5v14H4zM10 5h5v14h-5zM16 6l4 1-3 13-4-1z" />
  {:else if name === 'words'}
    <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
    <path d="M5 17a3 3 0 0 1 3-3h11" />
  {:else if name === 'review'}
    <path d="M20 12a8 8 0 1 1-3-6.2" />
    <path d="M20 4v5h-5" />
  {:else if name === 'compass'}
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" />
  {:else if name === 'settings'}
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" />
  {:else if name === 'volume'}
    <path d="M4 9v6h4l5 4V5L8 9H4z" />
    <path d="M16 9a4 4 0 0 1 0 6" />
  {:else if name === 'bookmark'}
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  {:else if name === 'bookmark-filled'}
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" fill="currentColor" />
  {:else if name === 'close'}
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  {:else if name === 'back'}
    <path d="m15 18-6-6 6-6" />
  {:else if name === 'play'}
    <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" />
  {:else if name === 'pause'}
    <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
  {:else if name === 'stop'}
    <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'plus'}
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  {:else if name === 'minus'}
    <path d="M5 12h14" />
  {:else if name === 'upload'}
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  {:else if name === 'search'}
    <circle cx="11" cy="11" r="7" />
    <path d="m21 21-4.35-4.35" />
  {:else if name === 'trash'}
    <path d="M3 6h18" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
  {:else if name === 'chevron-down'}
    <path d="m6 9 6 6 6-6" />
  {:else if name === 'chevron-up'}
    <path d="m18 15-6-6-6 6" />
  {:else if name === 'eye'}
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  {:else if name === 'eye-off'}
    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
    <line x1="2" y1="2" x2="22" y2="22" />
  {:else if name === 'sparkles'}
    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
  {:else if name === 'copy'}
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  {:else if name === 'check'}
    <path d="M20 6 9 17l-5-5" />
  {:else if name === 'external'}
    <path d="M15 3h6v6" />
    <path d="M10 14 21 3" />
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  {:else if name === 'translate'}
    <path d="m5 8 6 6" />
    <path d="m4 14 6-6 2-3" />
    <path d="M2 5h12" />
    <path d="M7 2h1" />
    <path d="m22 22-5-10-5 10" />
    <path d="M14 18h6" />
  {:else if name === 'user'}
    <circle cx="12" cy="8" r="4" />
    <path d="M4 20a8 8 0 0 1 16 0" />
  {:else if name === 'sync'}
    <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
    <path d="M16 16h5v5" />
  {:else if name === 'spaces'}
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.8" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8" />
  {:else if name === 'timeline'}
    <circle cx="6" cy="6" r="2" />
    <circle cx="6" cy="12" r="2" />
    <circle cx="6" cy="18" r="2" />
    <path d="M6 8v2M6 14v2M11 6h9M11 12h7M11 18h9" />
  {:else if name === 'analytics'}
    <path d="M4 20h16" />
    <path d="M6 16v-4" />
    <path d="M10 16V9" />
    <path d="M14 16v-5" />
    <path d="M18 16V6" />
  {:else if name === 'bell'}
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  {:else if name === 'convert'}
    <path d="M4 7h14" />
    <path d="m14 3 4 4-4 4" />
    <path d="M20 17H6" />
    <path d="m10 13-4 4 4 4" />
  {:else if name === 'command'}
    <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />
  {:else if name === 'panel-left'}
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18" />
  {:else if name === 'panel-right'}
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M15 3v18" />
  {:else if name === 'columns'}
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M12 3v18" />
  {:else if name === 'rotate'}
    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
  {:else if name === 'pin'}
    <path d="M12 17v5" />
    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
  {:else if name === 'archive'}
    <rect x="2" y="4" width="20" height="5" rx="1" />
    <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
    <path d="M10 13h4" />
  {:else if name === 'brain'}
    <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
    <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
    <path d="M12 5v13" />
  {:else if name === 'calendar'}
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  {:else if name === 'award'}
    <circle cx="12" cy="8" r="6" />
    <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
  {:else if name === 'keyboard'}
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 13h6" />
  {:else if name === 'english'}
    <path d="M3 19 8 5l5 14" />
    <path d="M5 14h6" />
    <circle cx="17.5" cy="15.5" r="3.5" />
    <path d="M21 12v7" />
  {:else if name === 'exam'}
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
  {:else if name === 'footprints'}
    <path d="M7 4c1.7 0 2.6 2 2.6 4.6 0 2.4-.9 4.4-2.6 4.4S4.4 11 4.4 8.6C4.4 6 5.3 4 7 4Z" />
    <path d="M5 16.5c0 1.4.9 2.5 2 2.5s2-1.1 2-2.5" />
    <path d="M17 8c1.7 0 2.6 2 2.6 4.6 0 2.4-.9 4.4-2.6 4.4s-2.6-2-2.6-4.4C14.4 10 15.3 8 17 8Z" />
    <path d="M15 20.3c.3.5.9.8 2 .7 1.1 0 1.7-.4 2-1" />
  {:else if name === 'lesson'}
    <rect x="3" y="4" width="18" height="12" rx="1.5" />
    <path d="M7 20l2-4M17 20l-2-4M7 9l3 2 3-3 4 3" />
  {:else if name === 'mic'}
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  {:else if name === 'pen'}
    <path d="M17 3l4 4L8 20l-5 1 1-5Z" />
    <path d="M14 6l4 4" />
  {:else if name === 'question'}
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.4v.3" />
    <circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none" />
  {:else if name === 'note'}
    <path d="M6 3h9l4 4v14H6z" />
    <path d="M15 3v4h4M9 12h7M9 16h5" />
  {:else if name === 'image'}
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="m21 16-5-5-9 9" />
  {:else if name === 'headphones'}
    <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
    <rect x="3" y="14" width="4" height="6" rx="1.5" />
    <rect x="17" y="14" width="4" height="6" rx="1.5" />
  {:else if name === 'lock'}
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  {:else if name === 'clock'}
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  {:else if name === 'alert'}
    <path d="M12 4l9 16H3z" />
    <path d="M12 10v4M12 17h.01" />
  {/if}
</svg>
