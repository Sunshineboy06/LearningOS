<script lang="ts">
  let { kind }: { kind: 'reading' | 'course' | 'review' } = $props();
</script>

<svg width="120" height="94" viewBox="0 0 144 112" fill="none" aria-hidden="true">
  <ellipse cx="73" cy="95" rx="53" ry="6" fill="#315590" opacity=".10"/>
  {#if kind === 'reading'}
    <g transform="rotate(-9 70 60)">
      <path d="M11 29Q43 23 70 38Q94 23 132 29V92Q95 86 70 99Q41 85 11 92Z" fill="#214b9e"/>
      <path d="M11 24Q43 18 70 33Q94 18 132 24V87Q95 81 70 94Q41 80 11 87Z" fill="#4385ed"/>
      <path d="M17 22Q44 17 70 33V89Q43 77 17 82Z" fill="#c0dafa"/>
      <path d="M70 33Q94 16 126 22V82Q96 76 70 89Z" fill="#d7eaff"/>
      <path d="M23 14Q51 14 70 33V85Q47 68 23 70Z" fill="#e9f4ff"/>
      <path d="M70 33Q90 13 119 14V70Q91 70 70 85Z" fill="#fff" stroke="#d5e7ff"/>
      <path d="M32 30Q46 30 60 40M32 40Q46 40 60 50M32 50Q46 50 54 56M80 40Q96 30 109 30M80 50Q96 40 109 40M80 60Q95 50 109 50" stroke="#85b0e8" stroke-width="3" stroke-linecap="round"/>
      <path d="M96 18L106 15V45L101 41L96 47Z" fill="#f69b4c"/>
    </g>
  {:else if kind === 'course'}
    <g transform="rotate(8 72 57)" stroke-linejoin="round">
      <path d="M18 49L89 29L127 59V85L58 105L18 80Z" fill="#13756e"/>
      <path d="M19 62L87 42L126 67V81L58 100L19 76Z" fill="#d1f1e6"/>
      <path d="M18 42L87 22L127 50V67L58 86L18 60Z" fill="#48b9a2"/>
      <path d="M58 86V105L18 80V60Z" fill="#188b7e"/>
      <path d="M23 40L88 16L122 36V56L57 78L23 57Z" fill="#bd6928"/>
      <path d="M29 39L88 17L121 36V52L57 74L29 56Z" fill="#fff2d9"/>
      <path d="M23 32L88 10L123 31V37L57 59L23 38Z" fill="#ffc065"/>
      <path d="M23 32L57 53V78L23 57Z" fill="#ee9443"/>
      <path d="M32 42L32 56M37 45V59" stroke="#ffd692" stroke-width="3"/>
      <path d="M67 32L90 24L99 29L76 38Z" fill="#fff2d9"/>
      <path d="M95 72L105 69V91L100 89L95 94Z" fill="#255788"/>
    </g>
  {:else}
    <rect x="16" y="31" width="81" height="65" rx="9" transform="rotate(-12 16 31)" fill="#9675d6"/>
    <g transform="rotate(9 87 60)">
      <rect x="44" y="25" width="83" height="68" rx="10" fill="#e5dcff" stroke="#b099df" stroke-width="2"/>
      <path d="M70 59L82 71L104 46" stroke="#7756bd" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  {/if}
</svg>
