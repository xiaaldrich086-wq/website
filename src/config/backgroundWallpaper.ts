import type { BackgroundWallpaperConfig } from "@/types/backgroundWallpaper";
import siteSettings from "./site-settings.json";

export const backgroundWallpaper: BackgroundWallpaperConfig = {
	// 壁纸模式："banner" 横幅壁纸，"fullscreen" 全屏壁纸，"overlay" 覆盖透明，"none" 纯色背景无壁纸
	// 默认值来自 src/config/site-settings.json，可在后台「主题设置」里切换。
	// 首页首屏使用框架自带的「全屏壁纸」：壁纸固定铺满首屏，内容滚动时覆盖上来。
	// 配合 fullscreen.layout = "hero"；首屏标题/副标题/入口由 common.homeText 驱动。
	mode: siteSettings.wallpaperMode as BackgroundWallpaperConfig["mode"],
	// 是否启用背景视频播放，配置后将在导航栏显示视频播放按钮
	// 原模板萤火虫视频已移除（外链他人图床），待放入自己的视频后再开启
	playerEnable: false,
	/**
	 * 背景图片配置
	 * 图片路径支持三种格式：
	 * 1. public 目录（以 "/" 开头，不优化）："/assets/images/banner.avif"
	 * 2. src 目录（不以 "/" 开头，自动优化但会增加构建时间，推荐）："assets/images/banner.avif"
	 * 3. 远程 URL："https://example.com/banner.jpg"
	 * 注意：远程URL和public目录的图片不会被优化，请确保图片体积足够小以免影响加载速度
	 *
	 * 建议不要替换d1-d6，m1-m6这些默认示例图片，但你可以删除掉节省空间
	 * 因为以后可能会更换示例图片，导致你自定义的图片被覆盖
	 * 所以建议使用自己的图片的时候命名为其他名称，不要使用d1-d6，m1-m6这些名称
	 *
	 * 如果只使用一张图片或者使用随机图API，推荐直接使用字符串格式：
	 * desktop: "https://t.alcy.cc/pc",   // 随机图API
	 * desktop: "assets/images/DesktopWallpaper/d1.avif", // 单张图片
	 *
	 * mobile: "https://t.alcy.cc/mp", // 随机图API
	 * mobile: "assets/images/MobileWallpaper/m1.avif", // 单张图片
	 *
	 * 支持配置多张图片（数组），每次刷新页面随机显示一张：
	 * desktop: [
	 * "assets/images/DesktopWallpaper/d1.avif",
	 * "assets/images/DesktopWallpaper/d2.avif",
	 * ],
	 *
	 * mobile:[
	 *   "assets/images/MobileWallpaper/m1.avif",
	 *   "assets/images/MobileWallpaper/m2.avif",
	 * ],
	 */
	src: {
		// 桌面背景图片（支持单张或多张随机）
		// 幻想变现：黄金时刻 + 晚霞暖调空镜（AI 生成，与站内色板对齐）
		desktop: [
			"assets/images/DesktopWallpaper/golden-classroom.png",
			"assets/images/DesktopWallpaper/sunset-river.png",
			"assets/images/DesktopWallpaper/dusk-street.png",
			"assets/images/DesktopWallpaper/warm-lamp-room.png",
		],
		// 移动背景图片（支持单张或多张随机）
		mobile: [
			"assets/images/MobileWallpaper/m-clouds.png",
			"assets/images/MobileWallpaper/m-window-sunset.png",
			"assets/images/MobileWallpaper/m-sunlit-path.png",
			"assets/images/MobileWallpaper/m-sea-sunset.png",
		],
		// 背景视频播放地址
		// 支持单个视频路径（字符串）或多个视频循环（数组，参考上面壁纸配置）
		// 支持远程视频URL，本地视频请放在 public/assets/videos/ 目录下
		// playerUrl: "/assets/videos/firefly.mp4",
	},
	// 横幅壁纸和全屏壁纸共享配置
	common: {
		// 壁纸遮罩暗度，0-1 之间，值越大越暗。
		// 保持 0：照片不做任何压暗，细节完整；首屏文字的可读性由下面的 textColor 负责
		// （按每张壁纸各自的亮暗选近白/近黑纯色，见 src/utils/wallpaper-text-color-utils.ts）
		dimOpacity: 0,
		// 手动指定横幅文字色（十六进制，如 "#f1e5da"）。
		// 不填（推荐）：由 scripts/generate-wallpaper-text-colors.ts 按每张壁纸取色，
		//   换壁纸就换字色 —— 亮图配近黑字、暗图配近白字，并掺入该图的色相。
		// 填了：所有壁纸统一用这个颜色，适合壁纸色调本来就统一、或不认同自动选色时兜底。
		// 改了取色算法或阈值后，跑一次 `pnpm wallpaper-colors` 重新生成色表。
		// textColor: "#f1e5da",
		// 多视频播放模式："order" 顺序循环，"random" 随机切换（仅当 playerUrl 为数组时生效）
		playerMode: "random",
		// 主页横幅文字
		homeText: {
			// 是否启用主页横幅文字
			enable: true,
			// 主页横幅主标题
			title: "幻想变现",
			// 主页横幅主标题字体大小（对齐此前首屏的海报级字号）
			titleSize: "clamp(72px, 12vw, 160px)",
			// 主页横幅副标题
			subtitle: [
				"把幻想，一点一点做成现实",
				"雨停之后，地形开始呼吸",
				"每一个琴键，是一颗念头的形状",
				"不需要观众，但需要完成",
				"幻想正在变现中",
			],
			// 主页横幅副标题字体大小
			subtitleSize: "1.5rem",
			typewriter: {
				// 是否启用打字机效果
				// 打字机开启 → 循环显示所有副标题
				// 打字机关闭 → 每次刷新随机显示一条副标题
				enable: true,
				// 打字速度（毫秒）
				speed: 100,
				// 删除速度（毫秒）
				deleteSpeed: 50,
				// 完全显示后的暂停时间（毫秒）
				pauseTime: 2000,
			},
			// 是否显示标题下方的链接图标
			linksEnable: true,
			// 首页横幅标题下方的链接图标（可选，支持 showName 显示文字）
			// 图标支持 Iconify 格式：fa7-brands:github、fa7-solid:envelope、mdi:rss 等
			links: [
				// 先给出「去哪儿看证据」，再给具体作品，最后才是订阅
				{
					name: "看作品",
					icon: "material-symbols:rocket-launch",
					url: "/projects/",
					showName: true,
				},
				{
					name: "音乐可视化",
					icon: "material-symbols:graphic-eq",
					url: "/music/",
					showName: true,
				},
				{
					name: "RSS",
					icon: "fa7-solid:rss",
					url: "/rss/",
				},
			],
		},
		// 壁纸轮播配置，横幅壁纸和全屏壁纸共享，仅在配置多张图片时生效
		carousel: {
			// 是否启用壁纸轮播；关闭时保持每次刷新随机显示一张
			enable: false,
			// 轮播切换间隔（毫秒）
			interval: 5000,
			// 过渡效果: 'fade' 渐变 | 'zoom' 缩放 | 'slide' 滑动 | 'kenburns' 旋转木马
			transitionEffect: "zoom",
		},
		// 水波纹动画效果配置，开启会影响页面性能，增加内存占用，请根据自己的喜好开启
		waves: {
			enable: {
				// 桌面端是否启用水波纹动画效果
				desktop: true,
				// 移动端是否启用水波纹动画效果
				mobile: true,
			},
		},
		// 渐变过渡效果配置，当水波纹关闭时自动启用，提供壁纸底部到背景色的平滑过渡
		gradient: {
			enable: {
				// 桌面端是否启用渐变过渡
				desktop: true,
				// 移动端是否启用渐变过渡
				mobile: true,
			},
			// 渐变高度
			height: "10%",
		},
	},
	// Banner模式特有配置
	banner: {
		// 图片位置
		// 支持所有CSS object-position值，如: 'top', 'center', 'bottom', 'left top', 'right bottom', '25% 75%', '10px 20px'..
		// 如果不知道怎么配置百分百之类的配置，推荐直接使用：'center'居中，'top'顶部居中，'bottom' 底部居中，'left'左侧居中，'right'右侧居中
		position: "0% 20%",
		// 文章横幅信息："description" 显示描述，"meta" 显示日期、字数和阅读时长
		postInfo: {
			mode: "description",
		},
		// 导航栏配置
		navbar: {
			// 导航栏透明模式："semi" 半透明，"semifull" 动态透明，"none" 纯色不透明
			transparentMode: "semi",
			// 毛玻璃模糊度，0 即关闭导航栏的毛玻璃
			// 注意：导航栏子菜单与浮动面板始终保留毛玻璃，模糊度跟随此项但有最小值
			blur: 12,
		},
	},
	// 覆盖透明覆盖模式特有配置
	overlay: {
		// 层级，确保壁纸在背景层
		zIndex: -1,
		// 壁纸透明度
		opacity: 0.8,
		// 背景模糊度
		blur: 10,
		// 卡片透明度，0-1之间，值越小越透明
		cardOpacity: 0.6,
	},
	// 全屏壁纸模式特有配置
	// 壁纸模糊度(blur)、卡片透明度(cardOpacity)、层级(zIndex) 复用上方 overlay 模式的配置；
	// 背景透明度(opacity)不适用（全屏壁纸不透明）；导航栏透明模式由 fullscreen.navbar.transparentMode 控制，脱离 banner 的 navbar 配置
	fullscreen: {
		// 布局模式："classic" 经典文档流全屏壁纸，"hero" 固定全屏首屏壁纸
		// hero：壁纸固定铺满首屏，首页内容推至首屏之下，下滑覆盖壁纸（对齐此前的整屏取景框观感）
		layout: "hero",
		// 图片位置
		position: "center",
		// 全屏壁纸模式的导航栏配置
		navbar: {
			// 导航栏透明模式："semi" 半透明，"semifull" 动态透明（仅首页顶部透明、下滑玻璃化；非首页均跟卡片半透明）
			transparentMode: "semifull",
			// 导航栏毛玻璃模糊度，0 即关闭（玻璃态生效）
			blur: 12,
		},
		// 首页下滑时壁纸模糊渐变开关（从 0 渐变为 overlay.blur 的最大模糊）
		// 关闭后该设备上全屏壁纸保持清晰（首页与非首页都不模糊），设置面板的模糊度滑块也会隐藏
		blurRamp: {
			enable: {
				// 桌面端是否启用模糊渐变
				desktop: true,
				// 移动端是否启用模糊渐变
				mobile: true,
			},
		},
	},
};
