/**
 * 曲库：可以用这台键盘钢琴弹的曲子与片段
 *
 * 选曲标准
 * 1. 公共版权（PD）作品或传统民歌旋律 —— 可以放心整首收录；
 * 2. 仍在版权保护期内的作品，只收录「主题动机片段」用于练习，
 *    并在 note 里写明；完整版请支持原版权。
 *
 * 全部是单声部简化改编，音域控制在四个八度内，
 * 目的是"打开就能跟着弹"，不是复刻原版钢琴谱。
 *
 * 记谱用极简字符串：音名 + 拍数，空格分隔；r 表示休止。
 * 例如 "C4 1 D4 1 E4 2" = C4 一拍、D4 一拍、E4 两拍。
 */

export type PianoSong = {
	id: string;
	title: string;
	artist: string;
	tags: string[];
	bpm: number;
	/** 片段（非完整曲） */
	partial?: boolean;
	/** 版权或演奏提示 */
	note?: string;
	melody: string;
};

export type PianoEvent = {
	/** 起始时间（拍） */
	at: number;
	/** 时长（拍） */
	dur: number;
	/** null 表示休止 */
	midi: number | null;
	/** 力度 0–1；不写就跟随当前力度设置。录音回放会带上自己的力度 */
	velocity?: number;
};

export const PIANO_SONGS: PianoSong[] = [
	/* ── 古典 · 公共版权 ── */
	{
		id: "ode-to-joy",
		title: "欢乐颂",
		artist: "贝多芬",
		tags: ["古典", "入门友好"],
		bpm: 96,
		melody:
			"E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:2 D4:2 D4:2 " +
			"E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:2 C4:2 C4:2",
	},
	{
		id: "canon-in-d",
		title: "卡农",
		artist: "帕赫贝尔",
		tags: ["古典", "婚礼常用"],
		bpm: 84,
		melody:
			"E5:2 C5 D5 B4 | G4:1 E4 C5 D5 | B3:1 B3 C4 D4 | E4 C4 D4 E4 | " +
			"C4 C4 D4 E4 | G4 E4 D4 F4 | E4:2 D4 C4 B3:2",
	},
	{
		id: "fuer-elise",
		title: "致爱丽丝（片段）",
		artist: "贝多芬",
		tags: ["古典", "片段"],
		bpm: 72,
		partial: true,
		melody:
			"E5 D#5 E5 D#5 E5 B4 D5 C5 | A4:2 r:1 C4 E4 A4:2 | " +
			"B4:2 E4 G#4 B4:2 | C5:2 E5 C5 B4 A4:2",
	},
	{
		id: "brahms-lullaby",
		title: "摇篮曲",
		artist: "勃拉姆斯",
		tags: ["古典", "安静"],
		bpm: 66,
		melody:
			"E4:2 E4 G4 G4 | E4 A4 G4:2 | F4:2 F4 E4 D4 | C4 D4 E4 F4 F4 E4 D4 C4 D4 G3:2",
	},
	{
		id: "bach-minuet",
		title: "小步舞曲",
		artist: "巴赫",
		tags: ["古典", "三拍子"],
		bpm: 112,
		melody:
			"D5:2 G4 A4 B4 C5 D5 G4:2 | E5 C5 D5 E5 F#5 D5:2 | " +
			"D5 G4 A4 B4 C5 D5 G4:2 | C5 D5 C5 B4 A4 B4 C5 A4:2",
	},
	{
		id: "bach-air",
		title: "G 弦上的咏叹调（片段）",
		artist: "巴赫",
		tags: ["古典", "片段"],
		bpm: 60,
		partial: true,
		melody:
			"C3:4 E3:2 D3:2 C3:2 B2:2 | C3:4 G3:2 A3:2 B3:2 C4:2 | " +
			"A3:4 F3:2 E3:2 D3:2 C3:4",
	},
	{
		id: "mozart-theme",
		title: "小星星变奏曲主题（片段）",
		artist: "莫扎特",
		tags: ["古典", "片段"],
		bpm: 120,
		partial: true,
		melody:
			"F#4 A4 D5 F#5 | E5 D5 F#4 G4 | A4 B4 C#5 D5:2 | C#5 B4 A4 B4 C#5:2",
	},
	{
		id: "turkish-march",
		title: "土耳其进行曲（片段）",
		artist: "莫扎特",
		tags: ["古典", "片段"],
		bpm: 126,
		partial: true,
		melody:
			"A4 G4 F#4 G4 A4 C5 A4 A4 | G4 A4 G4 F#4 E4 F#4 G4 A4 | " +
			"A4 G4 F#4 G4 A4 C5 D5:2 | C5 B4 A4 G4 F#4 E4 D4 C4:2",
	},
	{
		id: "vivaldi-spring",
		title: "四季·春（片段）",
		artist: "维瓦尔第",
		tags: ["古典", "片段"],
		bpm: 104,
		partial: true,
		melody:
			"E4 E4 E4:2 B4:2 | C5 B4 A4 G4:2 | F#4 G4 A4 B4:2 | C5:2 B4:2 A4:2 G4:4",
	},

	/* ── 圣诞 / 影视 ── */
	{
		id: "jingle-bells",
		title: "铃儿响叮当",
		artist: "J. Lord Pierpont",
		tags: ["圣诞", "经典"],
		bpm: 100,
		note: "1857 年作品，已进入公有领域",
		melody:
			"E4:2 E4 E4:2 | E4:2 E4 E4:2 | E4:2 G4 C4:2 D4:2 | E4:4 F4:2 F4:2 | " +
			"F4:2 E4 D4:2 E4:2 | D4 E4 F4:2 E4:2 | D4:2 E4 D4:2 G4:2 | E4:4 " +
			"C4:2 C4:2 | G4:2 C4:2 C4:2 | G4:2 B4:2 A4:2 G4:2 | F4:2 E4 D4:2 C4:2 | " +
			"G4:2 E4:2 G4:2 C4:2 | D4:4",
	},
	{
		id: "merry-christmas",
		title: "圣诞快乐",
		artist: "We Wish You a Merry Christmas",
		tags: ["圣诞", "经典"],
		bpm: 88,
		note: "传统圣诞颂歌，公有领域",
		melody:
			"G4 G4 A4 G4 C5:2 | B4 B4 A4 B4 D5:2 | C5:2 A4 G4 A4:2 | " +
			"G4:2 F4 F4 E4 D4 C5:2",
	},
	{
		id: "silent-night",
		title: "平安夜",
		artist: "奥地利民谣",
		tags: ["圣诞", "安静"],
		bpm: 72,
		note: "1818 年奥地利民谣，公有领域",
		melody:
			"G4 A4 G4 A4 G4 A4 G4 E4:1 | C4:2 C4:2 E4:2 | D4 F4 D4 F4 D4 B3 D4 C4:2",
	},
	{
		id: "mrl-theme",
		title: "圣诞快乐，劳伦斯先生 · 主题片段",
		artist: "坂本龙一",
		tags: ["影视", "主题片段"],
		bpm: 76,
		partial: true,
		note: "电影配乐（1983）仍在版权保护期内，此处仅收录主题动机供练习",
		melody:
			"E5:1 D5 E5 A4:1 E5 D5 | E5:1 D5 E5 G4:1 E5 D5 | " +
			"E5:1 G4 E5 D5 C5:1 D5 C5 | D5:1 C5 D5 C5:2 | " +
			"B4:1 A4 B4 E4:1 B4 A4 | B4:1 A4 B4 G4:1 A4 B4 | C5:2 B4:1 A4 G4:1 A4 | B4:4",
	},

	/* ── 民歌 ── */
	{
		id: "molihua",
		title: "茉莉花",
		artist: "中国民歌",
		tags: ["民歌", "中国风"],
		bpm: 76,
		melody:
			"E4:2 E4 G4 A4:2 C5:1 A4:1 G4:2 | F4:2 F4 G4 A4:2 G4:1 F4:1 E4:2 | " +
			"E4:2 E4 G4 A4:2 C5:1 A4:1 G4:2 | F4:2 G4:1 F4:1 E4:4",
	},
	{
		id: "song-bie",
		title: "送别",
		artist: "李叔同",
		tags: ["民歌", "中国风", "安静"],
		bpm: 68,
		melody:
			"G4:2 E4 G4 C5:2 | G4:1 E4 G4 D5:2 | C5:2 A4 C5:2 G4:2 | " +
			"A4:1 B4 C5:2 D5:2 | E5:3 D5:1 C5:1 B4:1 G4:4",
	},
	{
		id: "greensleeves",
		title: "绿袖子",
		artist: "爱尔兰民谣",
		tags: ["民歌", "经典"],
		bpm: 80,
		melody:
			"A4:2 C5 D5 E5:2 | F5:1 E5 D5:1 B4 G4:1 A4:2 | " +
			"G4:1 B4 C5:1 D5 E5:2 | F5:1 E5 D5:1 B4 A4:2",
	},
	{
		id: "auld-lang-syne",
		title: "友谊地久天长",
		artist: "苏格兰民谣",
		tags: ["民歌", "经典"],
		bpm: 92,
		melody:
			"C4:2 E4 G4 G4:2 | E4 E4 C4 D4 C4:4 | C4:2 E4 G4 G4:2 | " +
			"E4 E4 C4 D4 C4:4",
	},
];

/* ============================================================
 * 解析
 * ==========================================================*/
const SEMITONE: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

/** "C4" / "Bb4" / "F#5" → MIDI 音高；r（休止）返回 null */
export function tokenToMidi(token: string): number | null {
	const name = token.slice(0, -1);
	const octave = Number(token.slice(-1));
	const letter = name[0]?.toUpperCase();
	if (!letter || !(letter in SEMITONE)) return null;
	let semi = SEMITONE[letter];
	if (name.includes("#")) semi += 1;
	if (name.includes("b")) semi -= 1;
	return (octave + 1) * 12 + semi;
}

const cache = new Map<string, PianoEvent[]>();

/** 把紧凑记谱解析成按时间排序的事件列表 */
export function parseMelody(melody: string): PianoEvent[] {
	const hit = cache.get(melody);
	if (hit) return hit;

	const events: PianoEvent[] = [];
	let at = 0;
	for (const raw of melody.trim().split(/\s+/)) {
		if (!raw) continue;
		const [head, durRaw] = raw.split(":");
		const dur = durRaw ? Number(durRaw) : 1;
		if (head === "r") {
			at += dur;
			continue;
		}
		const midi = tokenToMidi(head);
		if (midi !== null) events.push({ at, dur, midi });
		at += dur;
	}
	events.sort((a, b) => a.at - b.at);
	cache.set(melody, events);
	return events;
}

/** 曲子的总长度（拍） */
export function songBeats(song: PianoSong): number {
	const events = parseMelody(song.melody);
	return events.length
		? events[events.length - 1].at + events[events.length - 1].dur
		: 0;
}
