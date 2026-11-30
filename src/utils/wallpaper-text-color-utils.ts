// 壁纸文字色：让横幅文字的高对比纯色跟着壁纸走。
// 数据由 scripts/generate-wallpaper-text-colors.ts 在构建期按图算出（分段与取色算法见该脚本注释）。

import textColorData from "@constants/wallpaper-text-colors.json";

export interface WallpaperTextColor {
	/** 高对比纯色（近白或近黑，掺了该壁纸的色相） */
	color: string;
	/** 描述字色本身：light = 近白字，dark = 近黑字。阴影方向与它相反 */
	mode: "light" | "dark";
}

/** 一张壁纸分两段取色：主标题（大字）/ 副标题与按钮（小字） */
export interface WallpaperTextColors {
	title: WallpaperTextColor;
	sub: WallpaperTextColor;
}

const COLORS = textColorData as Record<string, WallpaperTextColors>;

// 兜底：没算过的图（远程随机图、public 图、还没跑过脚本的新图）按近白字处理，与改动前的观感一致
const DEFAULT_TEXT_COLORS: WallpaperTextColors = {
	title: { color: "#ffffff", mode: "light" },
	sub: { color: "#ffffff", mode: "light" },
};

function normalizePath(p: string): string {
	return p.replace(/\/\.\//g, "/").replace(/\/+/g, "/");
}

function normalizeMode(mode: unknown): "light" | "dark" {
	return mode === "dark" ? "dark" : "light";
}

function normalizeEntry(
	entry: WallpaperTextColors | undefined,
): WallpaperTextColors | undefined {
	if (
		!entry ||
		typeof entry.title?.color !== "string" ||
		typeof entry.sub?.color !== "string"
	) {
		return undefined;
	}
	return {
		title: { color: entry.title.color, mode: normalizeMode(entry.title.mode) },
		sub: { color: entry.sub.color, mode: normalizeMode(entry.sub.mode) },
	};
}

/** 取某张壁纸的分段字色；未命中返回近白字 */
export function getWallpaperTextColors(
	src: string,
	basePath?: string,
): WallpaperTextColors {
	const fullPath = basePath ? normalizePath(`${basePath}/${src}`) : src;
	return (
		normalizeEntry(COLORS[fullPath] ?? COLORS[normalizePath(src)]) ??
		DEFAULT_TEXT_COLORS
	);
}

/**
 * 手动指定纯色时，按颜色自身的亮度判断该配深阴影还是浅阴影。
 * 阴影只负责托住笔画边缘在局部亮/暗处的可读性，所以方向必须与字色相反。
 */
export function getTextColorMode(hex: string): "light" | "dark" {
	const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
	if (!match) return "light";
	let value = match[1];
	if (value.length === 3) {
		value = value
			.split("")
			.map((c) => c + c)
			.join("");
	}
	const channel = (v: number): number => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	const luminance =
		0.2126 * channel(Number.parseInt(value.slice(0, 2), 16)) +
		0.7152 * channel(Number.parseInt(value.slice(2, 4), 16)) +
		0.0722 * channel(Number.parseInt(value.slice(4, 6), 16));
	return luminance > 0.5 ? "light" : "dark";
}
