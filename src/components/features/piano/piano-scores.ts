/**
 * 节奏游戏的最佳成绩。
 *
 * 按「曲子 + 模式 + 判定窗口」分别记一条最小记录，存在 localStorage 里；
 * 写不进去（隐私模式、配额满）就静默放弃 —— 游戏本身不受影响。
 */

export type BestScore = {
	score: number;
	rank: string;
	/** 准确率 0–1 */
	acc: number;
	maxCombo: number;
	/** 记录时间戳 */
	at: number;
};

const KEY = "firefly:piano-best";
/** 界面偏好：判定窗口与上次用的模式，刷新后还跟着人 */
const PREFS_KEY = "firefly:piano-prefs";
/** 最多留多少条，按时间淘汰 */
const MAX = 80;

export type PianoPrefs = {
	/** 判定窗口档位 */
	window?: string;
	/** 上次用的游戏模式 */
	mode?: string;
	/** 舞台/界面配色 */
	theme?: string;
	/** 是否开启「只判时机」的宽松档 */
	assist?: boolean;
};

export function loadPrefs(): PianoPrefs {
	try {
		const raw = localStorage.getItem(PREFS_KEY);
		if (!raw) return {};
		const data = JSON.parse(raw) as PianoPrefs;
		return data && typeof data === "object" ? data : {};
	} catch {
		return {};
	}
}

export function savePrefs(next: PianoPrefs): void {
	try {
		localStorage.setItem(
			PREFS_KEY,
			JSON.stringify({ ...loadPrefs(), ...next }),
		);
	} catch {
		/* 存不下就算了 */
	}
}

function read(): Record<string, BestScore> {
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return {};
		const data = JSON.parse(raw) as Record<string, BestScore>;
		return data && typeof data === "object" ? data : {};
	} catch {
		return {};
	}
}

function write(store: Record<string, BestScore>): void {
	try {
		const kept = Object.entries(store)
			.sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0))
			.slice(0, MAX);
		localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
	} catch {
		/* 存不下就算了 */
	}
}

/** 成绩的唯一键：换模式或换判定窗口都算不同的榜 */
export function bestKey(songId: string, mode: string, preset: string): string {
	return `${songId}|${mode}|${preset}`;
}

export function loadBest(key: string): BestScore | null {
	return read()[key] ?? null;
}

/**
 * 记一局成绩，返回"是否刷新了纪录"。
 * 先比分数，再比准确率 —— 分数带连击加成，先把分打高更要紧。
 */
export function saveBest(key: string, next: BestScore): boolean {
	const store = read();
	const prev = store[key];
	const better =
		!prev ||
		next.score > prev.score ||
		(next.score === prev.score && next.acc > prev.acc);
	if (better) {
		store[key] = next;
		write(store);
	}
	return better;
}
