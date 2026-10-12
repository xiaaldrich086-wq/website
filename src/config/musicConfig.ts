import type { MusicPlayerConfig } from "../types/musicConfig";

// 音乐播放器配置
export const musicPlayerConfig: MusicPlayerConfig = {
	// 是否在导航栏显示音乐播放器入口
	showInNavbar: true,

	// 是否在侧边栏显示音乐播放器组件
	showInSidebar: true,

	// 使用方式："meting" 使用 Meting API，"local" 使用本地音乐列表
	mode: "meting",

	// 默认音量 (0-1)
	volume: 0.7,

	// 播放模式：'list'=列表循环, 'one'=单曲循环, 'random'=随机播放
	playMode: "list",

	// 是否显启用歌词
	showLyrics: false,

	// Meting API 配置
	meting: {
		// Meting API 地址
		// 默认使用官方 API，也可以使用自定义 API
		api: "https://meting.mikus.ink/api?server=:server&type=:type&id=:id&r=:r",
		// 音乐平台：netease=网易云音乐, tencent=QQ音乐, kugou=酷狗音乐, xiami=虾米音乐, baidu=百度音乐
		server: "tencent",
		// 类型：song=单曲, playlist=歌单, album=专辑, search=搜索, artist=艺术家
		type: "playlist",
		// 歌单/专辑/单曲 ID 或搜索关键词
		id: "9762976072",
		// 认证 token（可选）
		auth: "",
		// 备用 API 配置（当主 API 失败时使用）
		fallbackApis: [
			"https://api.injahow.cn/meting/?server=:server&type=:type&id=:id",
			"https://api.moeyao.cn/meting/?server=:server&type=:type&id=:id",
		],
	},

	// 搜歌配置：在歌单面板内搜索，搜到的歌作为临时播放队列，点选即播，原歌单完整保留
	// 复用上面的 Meting API 与备用 API，走 type=search，无需任何后端
	search: {
		// 是否启用搜索框
		enable: true,
		// 搜索使用的平台。注意：Meting 对 QQ 音乐(tencent) 不提供 search 接口
		// （会返回 400 unknown type），因此搜索默认走网易云，搜索失败时也会自动回退网易云
		server: "netease",
		// 单次搜索返回的最大条数
		limit: 20,
	},

	// 本地音乐配置（当 mode 为 'local' 时使用）
	// 1. 支持传入歌词文件的路径
	// lrc: "/assets/music/lrc/使一颗心免于哀伤-哼唱.lrc",
	// 2. 或者直接填入歌词字符串内容
	// lrc: "[00:00.00]歌词内容...",
	local: {
		playlist: [
			{
				name: "使一颗心免于哀伤",
				artist: "知更鸟 / HOYO-MiX / Chevy",
				url: "/assets/music/使一颗心免于哀伤-哼唱.mp3",
				cover: "/assets/music/cover/109951169585655912.webp",
				lrc: "",
			},
		],
	},

	// 3D 音乐地形可视化（/music/ 页面）
	// 可视化不自己播歌，而是接管上面这个播放器的 <audio> 元素做频谱分析，
	// 因此搜索、歌单、歌词、切歌都与导航栏播放器完全同步。
	visualizer: {
		background: {
			dark: "#151009",
			light: "#151009",
		},
		camera: {
			position: {
				x: 0,
				y: 32,
				z: 52,
			},
		},
		autoRotate: true,
		autoRotateSpeed: 0.8,
		height: {
			// 静态地形起伏高度，不播放时也会有轻微波动
			idle: 0.6,
			// 超低频高度，主要影响中央区域的大起伏
			subBass: 4.0,
			// 低频高度，主要跟随鼓点和低音起伏
			bass: 3.0,
			// 中低频高度，补充地形整体层次
			lowMid: 2.0,
			// 中频高度，影响流动感较强的区域
			mid: 2.5,
			// 中高频高度，影响外围零散跳动
			highMid: 2.0,
			// 高能量瞬间的随机尖峰高度
			energy: 4.0,
			// 普通点击/音频涟漪高度
			ripple: 3.0,
			// 白色强调涟漪高度
			rippleAccent: 1.0,
		},
		// 主题色：想调别的颜色改这里，需与站点主题色相协调
		// 与站点一致的「冷 → 暖」六段：夜蓝 → 深蓝 → 灰蓝 → 冷雾 → 暖金 → 暖白。
		// 地形大面积走前四段（冷），只有高能量/明亮处才爬到后两段（暖）——
		// 这样暖色是"亮起来的那一刻"，不是底色。
		theme: {
			base1: "#0d1020",
			base2: "#2a3350",
			coolCore: "#5a6a9a",
			coolEdge: "#9aa8c8",
			warmCore: "#e8b98a",
			warmEdge: "#f2d9bc",
			rippleColor: "#9aa8c8",
			// 波纹冷暖锚点：安静/低频偏冷雾、明亮/高频偏暖金，与地形冷暖同步联动
			rippleCool: "#5a6a9a",
			rippleWarm: "#e8b98a",
			fogColor: "#0d1020",
			glowIntensity: 0.72,
		},
	},
};
