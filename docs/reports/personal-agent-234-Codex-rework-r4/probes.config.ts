import base from '../../../vite.config'
export default { ...base, envDir:false, test:{ ...base.test, include:['docs/reports/personal-agent-234-Codex-rework-r4/scripts/*.test.ts'] } }
