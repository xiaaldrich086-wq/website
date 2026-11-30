import type { AnnouncementConfig } from "../types/announcementConfig";

export const announcementConfig: AnnouncementConfig = {
	// 公告标题，留空则走i18n默认标题
	title: "",

	// 公告内容
	// 注意：公告面板当前在 sidebarConfig 中关闭（与右栏「最新动态」重复）。
	// 若重新开启，请保持这里的措辞与 content/dynamic 的最新进展一致，别出现「施工中 / 已上线」互相打架。
	content: "幻想变现中：3D 音乐地形已就位，键盘钢琴已上线。",

	// 是否允许用户关闭公告
	closable: true,

	link: {
		// 启用链接
		enable: true,
		// 链接文本
		text: "先看看地形",
		// 链接 URL
		url: "/music/",
		// 内部链接
		external: false,
	},
};
