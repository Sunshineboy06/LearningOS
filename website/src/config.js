// 官网的可配置常量。
// 下载清单由官网同源 /desktop/latest.json 提供（Nginx 代理到 Cloudflare R2 公开桶）；
// 清单里的 url 指向 CNB 国内加速下载，backup_url 指向 Cloudflare R2 备用下载。
export const SITE_CONFIG = {
  downloadBaseUrl: 'https://learningos2026.xyz/desktop',
  githubUrl: 'https://github.com/Sunshineboy06/LearningOS',
  githubReleasesUrl: 'https://github.com/Sunshineboy06/LearningOS/releases'
};
