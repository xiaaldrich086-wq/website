// 生成壁纸文字色：让横幅文字的高对比纯色跟着壁纸走
//
// 分两段取色，各取各自实际压住的那条横带：
//   主标题段（大字，占的面积最大）与副标题+按钮段。
// 之所以要分开，是因为一张图上下半段的明暗常常是相反的 ——
// 教室图上半是透亮的窗光、下半是偏暗的课桌与墙，同一行字色必然要牺牲一头：
// 主标题配近黑字才压得住窗光，副标题若跟着用近黑就糊在下半张里。
//
// 判据用**带内平均处**的对比度，不用最不利处：
// 标题是一整片铺在图上的，起决定作用的是它大部分笔画压住的那片底色。
// 按最不利处判会翻车 —— 只要横带边缘蹭到一块黑板，最暗处就极暗，
// "近黑字"被判出局，于是整行白字飘在明亮的窗光上。
// 最不利处的对比度仍然算出来，只写进日志当体检指标（局部想更稳就靠那点贴边浅阴影）。
//
// 字色不是纯白/纯黑，而是取该段的色相、按该段彩度给一点饱和：
// 暖调壁纸得到暖乳白/暖深棕，冷调壁纸得到冷月白/冷墨蓝，灰调壁纸几乎回到纯白/纯黑。
//
// 输出 src/constants/wallpaper-text-colors.json：
// { "assets/images/DesktopWallpaper/golden-classroom.png": {
//     "title": { "color": "#2c1e11", "mode": "dark" },
//     "sub":   { "color": "#f1e5da", "mode": "light" } } }

import fs from "node:fs/promises";
import path from "node:path";
import { glob } from "glob";
import sharp from "sharp";

const SRC_DIR = "src";
const OUTPUT_FILE = "src/constants/wallpaper-text-colors.json";
// 只扫壁纸目录顶层的成品图；_gen/ 之类存放原图与中间产物的子目录不参与
const WALLPAPER_GLOB =
	"{src/assets/images/DesktopWallpaper,src/assets/images/MobileWallpaper}/*.{png,jpg,jpeg,webp,avif}";

// 两条横带（相对图片宽高的比例）——只圈各自字形真正压住的那块。
// 取宽了会把字够不到的地方也算进来：右侧的黑板、下方的课桌都是暗的，
// 会把带内均值拽向暗端，于是明亮的教室图也被判成"该配白字"，正是要避免的错判。
//
// 数值来自浏览器里的实测（量 .banner-title / .banner-subtitle / .banner-links 的
// getBoundingClientRect 换算成页面占比）：
//   桌面 1440×900 / 1920×1080 / 1280×720 / 1024×768：
//     标题 y 0.31~0.54，副标题+按钮 y 0.53~0.69
//   移动 390×844 / 430×932 / 360×640：
//     标题 y 0.39~0.48（字号按 vw 缩放，整块更居中更扁），副标题+按钮 y 0.48~0.60
// 两端差得远，但桌面图与移动图本来就是分开配的，各用各的那套即可，不必折中。
//
// 横向上再往里收一点：图片按 object-cover 铺满时左右会被裁掉一小条
// （1920 宽的图铺 1440 视口时约裁掉 4%），收进来才不会统计到画面外的像素。
// 改过 homeText.titleSize / subtitleSize 之后，纵向占位会变，需要重跑本脚本。
const DESKTOP_TITLE_BAND: Band = { x0: 0.17, x1: 0.83, y0: 0.31, y1: 0.55 };
const DESKTOP_SUB_BAND: Band = { x0: 0.17, x1: 0.83, y0: 0.53, y1: 0.7 };
const MOBILE_TITLE_BAND: Band = { x0: 0.08, x1: 0.92, y0: 0.39, y1: 0.49 };
const MOBILE_SUB_BAND: Band = { x0: 0.08, x1: 0.92, y0: 0.47, y1: 0.61 };

interface Band {
	x0: number;
	x1: number;
	y0: number;
	y1: number;
}

/** 移动端壁纸目录用移动端的那套横带，其余按桌面处理 */
function bandsFor(filePath: string): { title: Band; sub: Band } {
	const isMobile = /MobileWallpaper/i.test(filePath);
	return isMobile
		? { title: MOBILE_TITLE_BAND, sub: MOBILE_SUB_BAND }
		: { title: DESKTOP_TITLE_BAND, sub: DESKTOP_SUB_BAND };
}

// 近白字 / 近黑字的亮度：压到接近两端，把对比度留给"硬压"这件事。
// 没有取到 0.95 那样极端，是因为 HSL 在 L=0.95 时可用彩度只剩 0.1，
// 掺进去的色相根本看不出来，"随图改色"就成了空话；0.90 是彩度与对比度的折中。
const LIGHT_TEXT_L = 0.9;
const DARK_TEXT_L = 0.12;
// 掺色强度上限，以及由带内彩度折算掺色强度的放大倍数
const TEXT_S_MAX = 0.45;
const TEXT_S_GAIN = 1.8;

// 取分位点用的采样比例：光照最亮 / 最暗的 5%
const WORST_PERCENTILE = 0.05;

interface WallpaperTextColor {
	color: string;
	/** mode 描述的是字色本身：light = 近白字压在暗带上，dark = 近黑字压在亮带上 */
	mode: "light" | "dark";
}

/** 一张壁纸要分两段取色：主标题 / 副标题与按钮 */
interface WallpaperTextColors {
	title: WallpaperTextColor;
	sub: WallpaperTextColor;
}

type TextColorMap = Record<string, WallpaperTextColors>;

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	const d = max - min;
	if (d === 0) return [0, 0, l];
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h: number;
	if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
	else if (max === gn) h = ((bn - rn) / d + 2) / 6;
	else h = ((rn - gn) / d + 4) / 6;
	return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	if (s === 0) {
		const v = Math.round(l * 255);
		return [v, v, v];
	}
	const hueToRgb = (p: number, q: number, t: number): number => {
		let tt = t;
		if (tt < 0) tt += 1;
		if (tt > 1) tt -= 1;
		if (tt < 1 / 6) return p + (q - p) * 6 * tt;
		if (tt < 1 / 2) return q;
		if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
		return p;
	};
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
	const p = 2 * l - q;
	return [
		Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
		Math.round(hueToRgb(p, q, h) * 255),
		Math.round(hueToRgb(p, q, h - 1 / 3) * 255),
	];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
	const hex = (n: number) => n.toString(16).padStart(2, "0");
	return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
	return [
		Number.parseInt(hex.slice(1, 3), 16),
		Number.parseInt(hex.slice(3, 5), 16),
		Number.parseInt(hex.slice(5, 7), 16),
	];
}

/** 感知亮度 0-1：gamma 编码值上的 0.299/0.587/0.114，与眼睛判断的亮暗一致 */
function perceptualBrightness(r: number, g: number, b: number): number {
	return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** 相对亮度 0-1：线性化后的分量，WCAG 对比度用 */
function relativeLuminance(r: number, g: number, b: number): number {
	const channel = (v: number): number => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(lumA: number, lumB: number): number {
	const lighter = Math.max(lumA, lumB);
	const darker = Math.min(lumA, lumB);
	return (lighter + 0.05) / (darker + 0.05);
}

interface BandSample {
	/** 带内的平均色，用来提取色相 */
	meanR: number;
	meanG: number;
	meanB: number;
	/** 带内平均感知亮度，只用于日志与人工判断 */
	meanBrightness: number;
	/** 按逐像素亮度排序后的相对亮度序列，用来取最亮/最暗处的分位点 */
	luminanceByBrightness: number[];
}

async function readBand(imagePath: string, band: Band): Promise<BandSample> {
	const meta = await sharp(imagePath).metadata();
	const width = meta.width ?? 0;
	const height = meta.height ?? 0;
	if (width === 0 || height === 0) throw new Error("无法读取图片尺寸");

	const left = Math.min(Math.round(width * band.x0), width - 1);
	const top = Math.min(Math.round(height * band.y0), height - 1);

	// 缩到 48x48 再统计：几十万像素求平均用不着，两千多个采样点足够稳
	const { data, info } = await sharp(imagePath)
		.extract({
			left,
			top,
			width: Math.max(
				1,
				Math.min(Math.round(width * (band.x1 - band.x0)), width - left),
			),
			height: Math.max(
				1,
				Math.min(Math.round(height * (band.y1 - band.y0)), height - top),
			),
		})
		.resize(48, 48, { fit: "inside" })
		.raw()
		.toBuffer({ resolveWithObject: true });

	const channels = info.channels;
	const pixels = Math.floor(data.length / channels);
	const samples: { brightness: number; luminance: number }[] = [];
	let sumR = 0;
	let sumG = 0;
	let sumB = 0;
	let sumBrightness = 0;

	for (let i = 0; i < pixels; i++) {
		const offset = i * channels;
		const r = data[offset];
		const g = data[offset + 1];
		const b = data[offset + 2];
		sumR += r;
		sumG += g;
		sumB += b;
		const brightness = perceptualBrightness(r, g, b);
		sumBrightness += brightness;
		samples.push({
			brightness,
			luminance: relativeLuminance(r, g, b),
		});
	}

	samples.sort((a, b) => a.brightness - b.brightness);

	return {
		meanR: sumR / pixels,
		meanG: sumG / pixels,
		meanB: sumB / pixels,
		meanBrightness: sumBrightness / pixels,
		luminanceByBrightness: samples.map((s) => s.luminance),
	};
}

/** 取带内"最亮的那一小撮"（forLight=false 时取最暗的）的相对亮度 */
function extremeLuminance(band: BandSample, forLight: boolean): number {
	const list = band.luminanceByBrightness;
	const index = forLight
		? Math.min(
				list.length - 1,
				Math.round((1 - WORST_PERCENTILE) * (list.length - 1)),
			)
		: Math.min(
				list.length - 1,
				Math.round(WORST_PERCENTILE * (list.length - 1)),
			);
	return list[index];
}

interface Pick extends WallpaperTextColor {
	/** 与带内平均处的对比度 —— 判据本身，也是这个颜色在整片标题区上的总体表现 */
	meanContrast: number;
	/** 与带内最不利处的对比度（最亮/最暗的 5%），作为"局部能差到什么程度"的体检指标 */
	worstContrast: number;
}

function pickTextColor(band: BandSample): Pick {
	const [hue, meanSaturation] = rgbToHsl(band.meanR, band.meanG, band.meanB);
	// 灰调图色相不可信，彩度低时把掺色强度也压下去，避免无中生有的偏色
	const saturation = Math.min(TEXT_S_MAX, meanSaturation * TEXT_S_GAIN);

	const lightColor = rgbToHex(hslToRgb(hue, saturation, LIGHT_TEXT_L));
	const darkColor = rgbToHex(hslToRgb(hue, saturation, DARK_TEXT_L));
	const lightLuminance = relativeLuminance(...hexToRgb(lightColor));
	const darkLuminance = relativeLuminance(...hexToRgb(darkColor));

	const brightest = extremeLuminance(band, true);
	const darkest = extremeLuminance(band, false);
	const meanLuminance =
		band.luminanceByBrightness.reduce((a, b) => a + b, 0) /
		band.luminanceByBrightness.length;

	// 判据用"带内平均处"：标题是一整片铺在图上的，起决定作用的是它大部分笔画压住的那片底色，
	// 而不是最亮/最暗的那 5%。按最不利处判会翻车：明亮的教室图里只要右侧带进一块黑板，
	// 最暗处就极暗，"近黑字"被判出局，于是整行白字飘在明亮的窗光上 —— 正是要避免的。
	// 最不利处的对比度仍然算出来，只作为日志里的体检指标（局部想更稳就靠那点贴边浅阴影）。
	const lightMean = contrastRatio(lightLuminance, meanLuminance);
	const darkMean = contrastRatio(darkLuminance, meanLuminance);
	const useLight = lightMean >= darkMean;

	return {
		color: useLight ? lightColor : darkColor,
		mode: useLight ? "light" : "dark",
		meanContrast: useLight ? lightMean : darkMean,
		worstContrast: useLight
			? contrastRatio(lightLuminance, brightest)
			: contrastRatio(darkest, darkLuminance),
	};
}

function filePathToKey(filePath: string): string {
	return path.relative(SRC_DIR, filePath).replace(/\\/g, "/");
}

async function main() {
	const files = (await glob(WALLPAPER_GLOB)).sort();
	if (files.length === 0) {
		console.log(`No wallpaper images matched: ${WALLPAPER_GLOB}`);
		return;
	}

	const colors: TextColorMap = {};
	console.log(`Processing ${files.length} wallpaper(s)...\n`);

	for (const file of files) {
		const key = filePathToKey(file);
		try {
			const resolved = path.resolve(file);
			const bands = bandsFor(file);
			const titleBand = await readBand(resolved, bands.title);
			const subBand = await readBand(resolved, bands.sub);
			const title = pickTextColor(titleBand);
			const sub = pickTextColor(subBand);
			colors[key] = {
				title: { color: title.color, mode: title.mode },
				sub: { color: sub.color, mode: sub.mode },
			};
			console.log(
				`${key}\n` +
					`  主标题段 rgb(${Math.round(titleBand.meanR)}, ${Math.round(titleBand.meanG)}, ${Math.round(titleBand.meanB)}) 平均亮度 ${titleBand.meanBrightness.toFixed(3)}` +
					`  →  ${title.color}（${title.mode === "light" ? "近白字" : "近黑字"}）平均处 ${title.meanContrast.toFixed(2)}:1【最不利处 ${title.worstContrast.toFixed(2)}:1】\n` +
					`  副标题段 rgb(${Math.round(subBand.meanR)}, ${Math.round(subBand.meanG)}, ${Math.round(subBand.meanB)}) 平均亮度 ${subBand.meanBrightness.toFixed(3)}` +
					`  →  ${sub.color}（${sub.mode === "light" ? "近白字" : "近黑字"}）平均处 ${sub.meanContrast.toFixed(2)}:1【最不利处 ${sub.worstContrast.toFixed(2)}:1】`,
			);
		} catch (error) {
			console.error(`  [ERROR] ${key}:`, error);
		}
	}

	// 每次全量重算并覆盖：阈值与算法会改，增量跳过会留下按老规则算出的旧色。
	// 图片没变时输出逐字节一致，不会造成 git 噪音。
	const dir = path.dirname(OUTPUT_FILE);
	await fs.mkdir(dir, { recursive: true });
	await fs.writeFile(
		OUTPUT_FILE,
		`${JSON.stringify(colors, null, 2)}\n`,
		"utf-8",
	);
	console.log(`\nDone! ${Object.keys(colors).length} entries → ${OUTPUT_FILE}`);
}

main();
