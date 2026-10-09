---
title: 这个博客的技术栈
published: 2026-10-08
description: 一份清单说清这片自留地的技术选型：为什么是 Astro + Svelte + Three.js，以及部署在哪。
tags: [Astro, TypeScript, Cloudflare, 博客]
category: 技术
---

## 选型一句话

**内容是 Markdown，页面是静态 HTML，只有"活着的那部分"才上客户端。**

## 骨架

- **框架** — [Astro 7](https://astro.build)：静态生成 + 岛屿架构，零 JS 起步
- **内容** — Content Collections：文章/项目/动态/特殊页，全靠 frontmatter 驱动
- **交互** — [Svelte 5](https://svelte.dev)：播放器、3D 控件、设置面板
- **3D** — [Three.js](https://threejs.org)：音乐地形可视化
- **声音** — Web Audio API：频谱分析、键盘钢琴
- **样式** — Tailwind CSS 4 + Stylus：主题变量、响应式、暗色模式
- **搜索** — Pagefind：构建期生成索引，零后端
- **部署** — Cloudflare Pages / Workers：静态托管 + 边缘函数

## 为什么大部分页面不写 JS

首页、文章页、归档页都是纯 HTML + CSS。换来的是首屏几乎不阻塞、搜索引擎直接拿到完整内容，也不需要为 hydration 失败写兜底方案。

只有播放器、3D 可视化、搜索面板、设置面板是岛屿（island），各自按需加载。

## 主题色怎么定的

站点的暖橙色不是随手挑的，是从横幅壁纸里反解出来的。Firefly 全站的按钮、标签、链接、代码块都由同一个色相派生，形式是 `oklch(L C var(--hue))`：

    // src/config/siteConfig.ts
    themeColor: {
      hue: 60, // OKLCH 色相，暖橙/金色落在 50–70
    }

所以换主题色只需要拖一下滑块，整站跟着变。

## 跑起来

    pnpm install
    pnpm dev        # http://localhost:4321
    pnpm build      # 图标、LQIPS、静态站点、字体子集、Pagefind 索引
    pnpm preview    # 本地预览生产构建

`dev` 模式下搜不到正文属于正常现象，站内兜底会退回到文章元数据索引。
