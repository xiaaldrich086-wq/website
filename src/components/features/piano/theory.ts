/**
 * 一点乐理工具：和弦识别与音阶过滤。
 *
 * 只做「够用」的程度，不追求完整和声分析：
 * 和弦按音级集合（pitch class set）匹配常见的三和弦与七和弦；
 * 音阶给出调内的音级集合，交给界面把调外音压暗。
 * 两个函数都是纯函数，方便单独验证。
 */

const NOTE_NAMES = [
	"C",
	"C#",
	"D",
	"D#",
	"E",
	"F",
	"F#",
	"G",
	"G#",
	"A",
	"A#",
	"B",
];

/** 音级（0–11）→ 音名 */
export function pcName(pc: number): string {
	return NOTE_NAMES[((pc % 12) + 12) % 12];
}

const pcOf = (midi: number): number => ((midi % 12) + 12) % 12;

type ChordShape = {
	name: string;
	/** 相对根音的半音数 */
	intervals: number[];
};

/** 从"音多"到"音少"匹配：七和弦优先，否则 C-E-G 会先被当成大三和弦 */
const CHORD_SHAPES: ChordShape[] = [
	{ name: "大七和弦", intervals: [0, 4, 7, 11] },
	{ name: "属七和弦", intervals: [0, 4, 7, 10] },
	{ name: "小七和弦", intervals: [0, 3, 7, 10] },
	{ name: "半减七和弦", intervals: [0, 3, 6, 10] },
	{ name: "减七和弦", intervals: [0, 3, 6, 9] },
	{ name: "大三和弦", intervals: [0, 4, 7] },
	{ name: "小三和弦", intervals: [0, 3, 7] },
	{ name: "减三和弦", intervals: [0, 3, 6] },
	{ name: "增三和弦", intervals: [0, 4, 8] },
	{ name: "挂四和弦", intervals: [0, 5, 7] },
	{ name: "挂二和弦", intervals: [0, 2, 7] },
];

export type ChordMatch = {
	/** 例：C 大三和弦 */
	label: string;
	/** 根音音级 */
	root: number;
};

/**
 * 从一组音高里认和弦。
 * 只看音级不看排列（转位也能认出来），认不出返回 null。
 */
export function detectChord(midis: number[]): ChordMatch | null {
	const pcs = [...new Set(midis.map(pcOf))].sort((a, b) => a - b);
	if (pcs.length < 3) return null;

	for (const shape of CHORD_SHAPES) {
		if (shape.intervals.length !== pcs.length) continue;
		for (const root of pcs) {
			const want = shape.intervals
				.map((i) => (root + i) % 12)
				.sort((a, b) => a - b);
			if (want.every((v, i) => v === pcs[i])) {
				return { label: `${pcName(root)} ${shape.name}`, root };
			}
		}
	}
	return null;
}

export type ScaleMode = "major" | "minor" | "pentatonic";

const SCALE_STEPS: Record<ScaleMode, number[]> = {
	/** 自然大调 */
	major: [0, 2, 4, 5, 7, 9, 11],
	/** 自然小调 */
	minor: [0, 2, 3, 5, 7, 8, 10],
	/** 大调五声音阶（没有半音，怎么按都不难听） */
	pentatonic: [0, 2, 4, 7, 9],
};

export type ScaleOption = {
	id: string;
	name: string;
	root: number;
	mode: ScaleMode;
};

/** 音阶指南可选的调：几个最常用的 */
export const SCALES: ScaleOption[] = [
	{ id: "c-major", name: "C 大调", root: 0, mode: "major" },
	{ id: "g-major", name: "G 大调", root: 7, mode: "major" },
	{ id: "f-major", name: "F 大调", root: 5, mode: "major" },
	{ id: "a-minor", name: "A 小调", root: 9, mode: "minor" },
	{ id: "c-penta", name: "C 五声", root: 0, mode: "pentatonic" },
];

/** 这个调包含哪些音级 */
export function scalePitchClasses(root: number, mode: ScaleMode): number[] {
	return SCALE_STEPS[mode].map((step) => (root + step) % 12);
}
