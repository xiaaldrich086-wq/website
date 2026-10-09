// 音乐播放器配置
export type MusicPlayerConfig = {
	// 使用方式：'meting' 或 'local'
	mode?: "meting" | "local"; // "meting" 使用 Meting API，"local" 使用本地音乐列表

	// 默认音量 (0-1)
	volume?: number;

	// 播放模式：'list'=列表循环, 'one'=单曲循环, 'random'=随机播放
	playMode?: "list" | "one" | "random";

	// 是否显示歌词
	showLyrics?: boolean;

	// 是否在导航栏显示音乐播放器
	showInNavbar?: boolean;

	// 是否在侧边栏显示音乐播放器组件
	showInSidebar?: boolean;

	// Meting API 配置
	meting?: {
		// Meting API 地址
		api?: string;

		// 音乐平台：netease=网易云音乐, tencent=QQ音乐, kugou=酷狗音乐, xiami=虾米音乐, baidu=百度音乐
		server?: "netease" | "tencent" | "kugou" | "xiami" | "baidu";

		// 类型：song=单曲, playlist=歌单, album=专辑, search=搜索, artist=艺术家
		type?: "song" | "playlist" | "album" | "search" | "artist";

		// 歌单/专辑/单曲 ID 或搜索关键词
		id?: string;

		// 认证 token（可选）
		auth?: string;

		// 备用 API 配置（当主 API 失败时使用）
		fallbackApis?: string[];
	};

	// 搜歌配置（基于 Meting API 的 type=search）
	// 搜索结果会作为「临时播放队列」，点击即播，原歌单完整保留，可一键返回歌单
	search?: {
		// 是否启用搜索框
		enable?: boolean;

		// 搜索使用的平台，留空（""）则沿用 meting.server
		// 注意：Meting 对部分平台不提供 search 接口，搜索失败时会自动回退到 netease 重试
		server?: "netease" | "tencent" | "kugou" | "xiami" | "baidu" | "";

		// 单次搜索返回的最大条数
		limit?: number;
	};

	// 本地音乐配置（当 mode 为 'local' 时使用）
	local?: {
		playlist?: Array<{
			name: string; // 歌曲名称
			artist: string; // 艺术家
			url: string; // 音乐文件路径（相对于 public 目录）
			cover?: string; // 封面图片路径（相对于 public 目录）
			lrc?: string; // 歌词内容，支持 LRC 格式
		}>;
	};

	// 3D 音乐地形可视化（/music/ 页面）配置
	visualizer?: MusicVisualizerConfig;
};

// 可视化主题配色
export type MusicVisualizerThemeConfig = {
	base1: string;
	base2: string;
	coolCore: string;
	coolEdge: string;
	warmCore: string;
	warmEdge: string;
	rippleColor: string;
	/** 深色波纹锚点（安静/低频时）。缺省回退到 rippleColor */
	rippleCool?: string;
	/** 暖色波纹锚点（明亮/高频时）。缺省回退到 warmEdge */
	rippleWarm?: string;
	fogColor: string;
	glowIntensity: number;
};

// 各频段对地形高度的贡献系数
export type MusicVisualizerHeightConfig = {
	idle: number;
	subBass: number;
	bass: number;
	lowMid: number;
	mid: number;
	highMid: number;
	energy: number;
	ripple: number;
	rippleAccent: number;
};

export type MusicVisualizerConfig = {
	background?: {
		dark: string;
		light: string;
	};
	camera?: {
		position?: {
			x: number;
			y: number;
			z: number;
		};
	};
	autoRotate?: boolean;
	autoRotateSpeed?: number;
	height?: MusicVisualizerHeightConfig;
	theme?: MusicVisualizerThemeConfig;
};
