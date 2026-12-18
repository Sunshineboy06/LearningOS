// Build-time channel flags. `npm run beta:build` / `beta:dev` run Vite in mode "beta", which
// loads the git-ignored `.env.beta.local`; formal builds never define these values.
export function isBetaBuild(): boolean {
  return import.meta.env.VITE_LO_BETA === '1';
}

export function betaDefaultDeepSeekKey(): string {
  return import.meta.env.VITE_LO_BETA === '1'
    ? (import.meta.env.VITE_LO_BETA_DEEPSEEK_API_KEY ?? '').trim()
    : '';
}
