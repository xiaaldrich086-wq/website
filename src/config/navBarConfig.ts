import {
	type NavBarConfig,
	type NavBarLink,
	type NavBarSearchConfig,
	NavBarSearchMethod,
} from "../types/navBarConfig";

// ============================================================================
// 导航栏配置 - 根据顺序动态生成导航栏链接
// NavBar Configuration - Dynamically generate navigation bar links based on order
// ============================================================================
const getDynamicNavBarConfig = (): NavBarConfig => {
	// 基础导航栏链接
	const links: NavBarLink[] = [];

	// 主页
	links.push(LinkPresets.Home);

	// 作品：把「幻想变现」的产物放在文章之前 —— 这是本站的主线
	// 每个作品都是「项目」里的一条，点进去先看它变成了什么样，再决定要不要打开
	links.push({
		name: "作品",
		url: "#",
		icon: "material-symbols:rocket-launch",
		children: [
			// 「项目」分组：具体作品都归在这一组下，标题本身不可点
			{
				name: "项目",
				url: "#",
				group: true,
				children: [
					{
						name: "音乐可视化",
						url: "/projects/music-visualizer/",
						icon: "material-symbols:graphic-eq",
						// 指向项目详情页，页面开关跟随「项目」
						pageKey: "projects",
					},
					{
						name: "键盘钢琴",
						url: "/projects/keyboard-piano/",
						icon: "material-symbols:piano",
						pageKey: "projects",
					},
					{
						name: "全部项目",
						url: "/projects/",
						icon: "material-symbols:apps",
						pageKey: "projects",
					},
				],
			},

			// 相册：与「项目」分组之间有分隔线
			LinkPresets.Gallery,
		],
	});

	// 文章及其子菜单
	links.push({
		name: "文章",
		url: "#",
		icon: "material-symbols:article",
		children: [
			// 归档
			LinkPresets.Archive,

			// 分类
			LinkPresets.Categories,

			// 标签
			LinkPresets.Tags,

			// 系列
			LinkPresets.Series,
		],
	});

	// 关于及其子菜单：原来散在「社交」「我的」里的内容全部收敛到这一处
	links.push({
		name: "关于",
		url: "#",
		icon: "material-symbols:info",
		children: [
			// 关于页面
			LinkPresets.About,

			// 动态
			LinkPresets.Dynamic,

			// 书签导航
			LinkPresets.Booknav,

			// 友链
			LinkPresets.Friends,

			// 留言
			LinkPresets.Guestbook,

			// 打赏
			LinkPresets.Sponsor,

			// 哔哩哔哩追番
			LinkPresets.Bilibili,

			// 番组计划
			LinkPresets.Bangumi,

			// VNDB
			LinkPresets.VNDB,

			// MyAnimeList
			LinkPresets.MAL,
		],
	});

	// ── 「链接」一级菜单已移除 ──────────────────────────────────
	// 原来这里挂的是 Firefly 主题作者的仓库（GitHub / Gitee / 官方文档），
	// 访客点进去会误以为是本站作者的仓库，且占用了一个一级菜单位。
	// 友链和关于都已经在「关于」菜单里，导航保持 4 个入口更干净。
	// 想加回自己的外链，照下面这个形状写即可：
	//
	// links.push({
	// 	name: "链接",
	// 	url: "#",
	// 	icon: "material-symbols:link",
	// 	children: [
	// 		{ name: "GitHub", url: "https://github.com/你的用户名", external: true, icon: "fa7-brands:github" },
	// 	],
	// });

	return { links } as NavBarConfig;
};

// 导航搜索配置
export const navBarSearchConfig: NavBarSearchConfig = {
	method: NavBarSearchMethod.PageFind,
};

// ============================================================================
// 链接预设 - 可自由自定义导航栏链接的名称、图标和URL
// Link Presets - Allows free customization of the name, icon, and URL of navigation bar links
// ============================================================================
export const LinkPresets: Record<string, NavBarLink> = {
	Home: {
		name: "主页",
		url: "/",
		icon: "material-symbols:home",
	},
	Archive: {
		name: "归档",
		url: "/archive/",
		icon: "material-symbols:archive",
	},
	Categories: {
		name: "分类",
		url: "/categories/",
		icon: "material-symbols:folder-open-rounded",
	},
	Tags: {
		name: "标签",
		url: "/tags/",
		icon: "material-symbols:tag-rounded",
	},
	Series: {
		name: "系列",
		url: "/series/",
		icon: "material-symbols:layers",
	},
	Friends: {
		name: "友链",
		url: "/friends/",
		icon: "material-symbols:link-2-rounded",
		pageKey: "friends",
	},
	Guestbook: {
		name: "留言",
		url: "/guestbook/",
		icon: "material-symbols:chat",
		pageKey: "guestbook",
	},
	Dynamic: {
		name: "动态",
		url: "/dynamic/",
		icon: "material-symbols:forum-rounded",
		pageKey: "dynamic",
	},
	Projects: {
		name: "项目",
		url: "/projects/",
		icon: "material-symbols:rocket-launch",
		pageKey: "projects",
	},
	Music: {
		name: "音乐可视化",
		url: "/music/",
		icon: "material-symbols:graphic-eq",
		pageKey: "music",
	},
	Piano: {
		name: "键盘钢琴",
		url: "/piano/",
		icon: "material-symbols:piano",
		pageKey: "piano",
	},
	Gallery: {
		name: "相册",
		url: "/gallery/",
		icon: "material-symbols:photo-library",
		pageKey: "gallery",
	},
	Booknav: {
		name: "书签导航",
		url: "/booknav/",
		icon: "material-symbols:bookmarks",
		pageKey: "booknav",
	},
	Bilibili: {
		name: "哔哩哔哩",
		url: "/bilibili/",
		icon: "fa7-brands:bilibili",
		pageKey: "bilibili",
	},
	Bangumi: {
		name: "番组计划",
		url: "/bangumi/",
		icon: "material-symbols:movie",
		pageKey: "bangumi",
	},
	VNDB: {
		name: "VNDB",
		url: "/vndb/",
		icon: "material-symbols:chrome-reader-mode-rounded",
		pageKey: "vndb",
	},
	MAL: {
		name: "AnimeList",
		url: "/myanimelist/",
		icon: "material-symbols:menu-book",
		pageKey: "mal",
	},
	Sponsor: {
		name: "打赏",
		url: "/sponsor/",
		icon: "material-symbols:favorite",
		pageKey: "sponsor",
	},
	About: {
		name: "关于我",
		url: "/about/",
		icon: "material-symbols:person",
	},
};

export const navBarConfig: NavBarConfig = getDynamicNavBarConfig();
