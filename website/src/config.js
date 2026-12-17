// 官网的可配置常量。
// 下载地址由官网同源 /desktop/latest.json 提供（Nginx 代理到 Cloudflare R2 公开桶），
// 安装包本体直链 R2，不经过 ECS 流量。
export const SITE_CONFIG = {
  downloadBaseUrl: 'https://learningos2026.xyz/desktop',
  githubUrl: 'https://github.com/Sunshineboy06/LearningOS',
  githubReleasesUrl: 'https://github.com/Sunshineboy06/LearningOS/releases'
};
