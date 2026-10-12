/**
 * 节奏游戏的判定与计分。
 *
 * 全部是纯函数 + 纯数据，和音频、DOM 无关，方便单独验证：
 * 谱面（chart）由曲库的事件序列换成秒制，玩家按键时在"同音、未判定"的音里
 * 找时间最近的那个，按时间差分档；超出窗口没人按的算漏。
 */

import type { PianoEvent } from "@/data/piano-songs";

/** 判定窗口（秒）：完美 / 好 / 差，再往外算漏 */
export type Windows = { perfect: number; good: number; ok: number };

export type WindowPreset = "loose" | "normal" | "strict";

/** 三档判定窗口：新手用宽松，熟手可以收紧 */
export const WINDOW_PRESETS: Record<WindowPreset, Windows> = {
	loose: { perfect: 0.18, good: 0.3, ok: 0.45 },
	normal: { perfect: 0.12, good: 0.22, ok: 0.34 },
	strict: { perfect: 0.08, good: 0.15, ok: 0.24 },
};

export const WINDOW_LABEL: Record<WindowPreset, string> = {
	loose: "宽松",
	normal: "标准",
	strict: "严格",
};

/** 由松到严，界面按这个顺序排 */
export const WINDOW_ORDER: WindowPreset[] = ["loose", "normal", "strict"];

/** 默认窗口 */
export const WINDOWS: Windows = WINDOW_PRESETS.normal;

export type Grade =
	| "perfect"
	| "good"
	| "ok"
	| "wrong"
	| "miss"
	/** 长音没按到底就松手 */
	| "broken";

export const GRADE_LABEL: Record<Grade, string> = {
	perfect: "完美",
	good: "好",
	ok: "差",
	wrong: "错音",
	miss: "漏",
	broken: "断",
};

/** 长音的门槛：写谱里的时值到这个长度才算"要按住"（秒） */
export const HOLD_MIN = 0.32;
/** 松手判定的宽限：差这么点就松也算按住（秒） */
export const HOLD_TOLERANCE = 0.14;

/** 这个音是不是长音 */
export function isHold(note: ChartNote): boolean {
	return note.dur >= HOLD_MIN;
}

/**
 * 长音松手时的判决：按到尾巴附近算过关，否则算断。
 * 纯函数，方便单独验证。
 */
export function holdVerdict(
	note: ChartNote,
	releasedAt: number,
): "ok" | "broken" {
	return releasedAt >= note.time + note.dur - HOLD_TOLERANCE ? "ok" : "broken";
}

export type ChartNote = {
	midi: number;
	/** 应发声时刻（秒，相对曲子起点） */
	time: number;
	/** 持续（秒）；达到 HOLD_MIN 的音要按住才算完成，见 isHold / holdVerdict */
	dur: number;
	state: "pending" | "hit" | "missed";
	grade?: Grade;
};

/** 把曲库的事件序列换成秒制谱面 */
export function buildChart(
	events: PianoEvent[],
	secondsPerBeat: number,
): ChartNote[] {
	const chart: ChartNote[] = [];
	for (const ev of events) {
		if (ev.midi === null) continue;
		chart.push({
			midi: ev.midi,
			time: ev.at * secondsPerBeat,
			dur: Math.max(0.05, ev.dur * secondsPerBeat),
			state: "pending",
		});
	}
	chart.sort((a, b) => a.time - b.time);
	return chart;
}

/** 时间差 → 档位（超出 ok 窗口返回 miss，交给调用方决定怎么用） */
export function judgeTiming(delta: number, windows: Windows = WINDOWS): Grade {
	const d = Math.abs(delta);
	if (d <= windows.perfect) return "perfect";
	if (d <= windows.good) return "good";
	if (d <= windows.ok) return "ok";
	return "miss";
}

export type JudgeState = {
	score: number;
	combo: number;
	maxCombo: number;
	counts: Record<Grade, number>;
};

export function newJudgeState(): JudgeState {
	return {
		score: 0,
		combo: 0,
		maxCombo: 0,
		counts: { perfect: 0, good: 0, ok: 0, wrong: 0, miss: 0, broken: 0 },
	};
}

/** 单音得分：完美按当前连击加成（每 50 连击翻一倍，封顶 3 倍） */
export function gradeScore(grade: Grade, combo: number): number {
	switch (grade) {
		case "perfect":
			return Math.round(100 * (1 + Math.min(combo, 100) / 50));
		case "good":
			return 60;
		case "ok":
			return 25;
		default:
			return 0;
	}
}

/** 记一次判定，返回新状态（错音、漏、断都会断连击） */
export function applyGrade(state: JudgeState, grade: Grade): JudgeState {
	const broke = grade === "wrong" || grade === "miss" || grade === "broken";
	const combo = broke ? 0 : state.combo + 1;
	return {
		score: state.score + gradeScore(grade, state.combo),
		combo,
		maxCombo: Math.max(state.maxCombo, combo),
		counts: { ...state.counts, [grade]: state.counts[grade] + 1 },
	};
}

/** 准确率：完美算 1、好 0.7、差 0.4，错音、漏、断算 0 */
export function accuracy(state: JudgeState): number {
	const { perfect, good, ok, wrong, miss, broken } = state.counts;
	const total = perfect + good + ok + wrong + miss + broken;
	if (total === 0) return 1;
	return (perfect + good * 0.7 + ok * 0.4) / total;
}

/** 结算评级 */
export function rankOf(value: number): "S" | "A" | "B" | "C" {
	if (value >= 0.95) return "S";
	if (value >= 0.85) return "A";
	if (value >= 0.7) return "B";
	return "C";
}

/**
 * 玩家按下某个音：在未判定的同音里找时间最近的一个。
 * assist = true 时只看时间、不看音高（「只判时机」的宽松档，用来开荒新曲子）。
 * 找到就标记命中并给出档位；找不到（或最近的那个也超出窗口）算错音。
 */
export function resolvePress(
	chart: ChartNote[],
	midi: number,
	at: number,
	windows: Windows = WINDOWS,
	assist = false,
): { note: ChartNote | null; grade: Grade } {
	let best: ChartNote | null = null;
	let bestDist = Number.POSITIVE_INFINITY;
	for (const note of chart) {
		if (note.state !== "pending") continue;
		if (!assist && note.midi !== midi) continue;
		const dist = Math.abs(note.time - at);
		if (dist < bestDist) {
			bestDist = dist;
			best = note;
		}
	}
	if (!best || bestDist > windows.ok) return { note: null, grade: "wrong" };
	const grade = judgeTiming(at - best.time, windows);
	best.state = "hit";
	best.grade = grade;
	return { note: best, grade };
}

export type Difficulty = { stars: 1 | 2 | 3; density: number };

/**
 * 难度：按音符密度（音 / 秒）粗分三档。
 * 用的是曲子自己的速度，所以"快的简单曲"和"慢的复杂曲"不会互相错判。
 */
export function difficultyOf(
	events: PianoEvent[],
	secondsPerBeat: number,
): Difficulty {
	let notes = 0;
	let end = 0;
	for (const ev of events) {
		if (ev.midi !== null) notes += 1;
		end = Math.max(end, ev.at + ev.dur);
	}
	const seconds = Math.max(0.001, end * secondsPerBeat);
	const density = notes / seconds;
	const stars: 1 | 2 | 3 = density < 1.2 ? 1 : density < 2 ? 2 : 3;
	return { stars, density };
}

/** 结算面板要显示的汇总 */
export function summarize(state: JudgeState): {
	rank: "S" | "A" | "B" | "C";
	acc: number;
	score: number;
	maxCombo: number;
	counts: Record<Grade, number>;
} {
	const acc = accuracy(state);
	return {
		rank: rankOf(acc),
		acc,
		score: state.score,
		maxCombo: state.maxCombo,
		counts: state.counts,
	};
}
