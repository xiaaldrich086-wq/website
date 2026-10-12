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

## 配色：冷主 + 暖辅的「冷暖交界」

这套配色不是单色相推到底，而是**两个色相分工**：冷色相（静谧蓝紫）负责结构 —— 背景、卡片、正文、链接、代码块；暖色相（暖灯橙）只做强调与情绪点 —— 选中文字、链接下划线、目录里"读到哪"的那一项、引用块的竖条。比例大约 7:3，暖色永远只是点缀，这是纪律，铺开就不安静了。

冷色相可由设置面板的滑块调整（它就是旧的"主题色"），暖色点缀固定在暖灯那一侧：

    /* src/styles/variables.styl */
    :root
      --hue-cool: 250   /* 冷：结构。滑块改的是它 */
      --hue-warm: 40    /* 暖：情绪点 */
      --hue: var(--hue-cool)   /* 兼容别名，老的 oklch(L C var(--hue)) 令牌照旧 */

    // src/config/siteConfig.ts
    themeColor: {
      hue: 250, // 冷色相默认值，静谧蓝紫约在 240–270
    }

明暗两套 oklch 调色板各自成套；页面底色还有一层固定的冷暖渐变（起点是冷掉的天空、终点是还没熄的暖灯）。两个踩过的坑写在注释里：stylus 会把 `oklch()` 里的 ` / alpha` 当成除法报错，必须用 `unquote(...)` 包住；暗色块原先漏定义了 `--deep-text`，暗色下标题会沿用明色的近黑色。

## 跑起来

    pnpm install
    pnpm dev        # http://localhost:4321
    pnpm build      # 图标、LQIPS、静态站点、字体子集、Pagefind 索引
    pnpm preview    # 本地预览生产构建

`dev` 模式下搜不到正文属于正常现象，站内兜底会退回到文章元数据索引。
