import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '吉星派对回放解析 · Astral Party Replay',
    short_name: '吉星回放解析',
    description: '《吉星派对》在线回放解析与对局时间轴复盘工具',
    start_url: '/',
    display: 'standalone',
    background_color: '#111622',
    theme_color: '#111622',
    icons: [
      {
        src: '/assets/UT_AccountHeadShot_70902.webp',
        sizes: '128x128',
        type: 'image/webp',
      },
      {
        src: '/assets/UT_AccountHeadShot_70902.ico',
        sizes: '64x64 32x32 24x24 16x16',
        type: 'image/x-icon',
      },
    ],
  };
}
