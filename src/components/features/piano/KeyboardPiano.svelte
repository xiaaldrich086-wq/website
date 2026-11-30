<script lang="ts">
import { onMount } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import {
	PIANO_SONGS,
	type PianoSong,
	parseMelody,
	songBeats,
} from "@/data/piano-songs";
import {
	accuracy,
	applyGrade,
	buildChart,
	type ChartNote,
	difficultyOf,
	GRADE_LABEL,
	type Grade,
	holdVerdict,
	isHold,
	type JudgeState,
	newJudgeState,
	resolvePress,
	summarize,
	WINDOW_LABEL,
	WINDOW_ORDER,
	WINDOW_PRESETS,
	type WindowPreset,
} from "./piano-game";
import {
	decodeTake,
	encodeTake,
	encodeWav,
	notesToEvents,
	type RecordedNote,
	secondsToBeats,
	type Take,
	takeBeats,
} from "./piano-record";
import {
	type BestScore,
	bestKey,
	loadBest,
	loadPrefs,
	saveBest,
	savePrefs,
} from "./piano-scores";
import {
	type PianoLayer,
	PianoSampleBank,
	type SampleHit,
} from "./sample-bank";
import { detectChord, SCALES, scalePitchClasses } from "./theory";

/**
 * 嵌到别的页面时用得到的两件事：
 * - `bus`：外部音频总线。给了就复用它的 AudioContext，并把声音接到它的输入上
 *   —— 可视化页靠这个把现场弹奏喂给自己的 AnalyserNode（3D 地形才会跟着动）。
 * - `compact`：精简外观，只留琴键与舞台。
 */
const {
	bus = null,
	compact = false,
}: {
	bus?: { ctx: AudioContext; input: AudioNode } | null;
	compact?: boolean;
} = $props();

/* ============================================================
 * 音名 / 频率工具
 * ==========================================================*/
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
/** 八度内属于白键的半音偏移 */
const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
/** 八度内属于黑键的半音偏移（C# D# F# G# A#） */
const BLACK_SEMITONES = [1, 3, 6, 8, 10];
/** KeyboardEvent.code → 琴键上显示的字符 */
const KEY_LABELS: Record<string, string> = {
	Comma: ",",
	Period: ".",
	Slash: "/",
	Semicolon: ";",
	Quote: "'",
	BracketLeft: "[",
	BracketRight: "]",
};
const labelOf = (code: string): string =>
	KEY_LABELS[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "");

const noteName = (midi: number): string =>
	`${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
const freqOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/* ============================================================
 * 键位方案：用 KeyboardEvent.code（与输入法/大小写无关）
 * 每套方案覆盖「一层」= 两个八度（偏移 0–24），
 * [ 与 ] 在两层之间切换，正好差两个八度，音名对齐。
 * ==========================================================*/
type Scheme = {
	id: string;
	name: string;
	desc: string;
	map: Record<string, number>;
};

const SCHEMES: Scheme[] = [
	{
		id: "standard",
		name: "标准 Z 行",
		desc: "下排 Z S X D C V G B H N J M… 走低八度，上排 Q 2 W 3 E 5 R T 接高八度",
		map: {
			KeyZ: 0,
			KeyS: 1,
			KeyX: 2,
			KeyD: 3,
			KeyC: 4,
			KeyV: 5,
			KeyG: 6,
			KeyB: 7,
			KeyH: 8,
			KeyN: 9,
			KeyJ: 10,
			KeyM: 11,
			Comma: 12,
			KeyL: 13,
			Period: 14,
			Semicolon: 15,
			Slash: 16,
			KeyQ: 17,
			Digit2: 18,
			KeyW: 19,
			Digit3: 20,
			KeyE: 21,
			KeyR: 22,
			Digit5: 23,
			KeyT: 24,
		},
	},
	{
		id: "home",
		name: "A 行",
		desc: "A S D F G H J K… 走低八度（黑键在 W E T Y U），Z X C V B N M 接高八度",
		map: {
			KeyA: 0,
			KeyW: 1,
			KeyS: 2,
			KeyE: 3,
			KeyD: 4,
			KeyF: 5,
			KeyT: 6,
			KeyG: 7,
			KeyY: 8,
			KeyH: 9,
			KeyU: 10,
			KeyJ: 11,
			KeyK: 12,
			KeyO: 13,
			KeyL: 14,
			KeyP: 15,
			Semicolon: 16,
			Quote: 17,
			KeyZ: 18,
			KeyX: 19,
			KeyC: 20,
			KeyV: 21,
			KeyB: 22,
			KeyN: 23,
			KeyM: 24,
		},
	},
	{
		id: "numeric",
		name: "数字区",
		desc: "1 Q Z 2 S X C… 是循环排法，任意调都是同一套手指位置",
		map: {
			Digit1: 0,
			KeyQ: 1,
			KeyZ: 2,
			Digit2: 3,
			KeyS: 4,
			KeyX: 5,
			KeyC: 6,
			KeyW: 7,
			KeyV: 8,
			KeyE: 9,
			KeyB: 10,
			KeyR: 11,
			KeyN: 12,
			KeyT: 13,
			KeyM: 14,
			Digit5: 15,
			Comma: 16,
			KeyY: 17,
			KeyU: 18,
			KeyI: 19,
			Digit6: 20,
			Digit7: 21,
			KeyO: 22,
			KeyP: 23,
			KeyL: 24,
		},
	},
];

/* ============================================================
 * 状态
 * ==========================================================*/
/** 完整视野：4 个八度（含顶端 C，共 49 键） */
const FULL_SPAN = 48;
/** 窄屏视野：2 个八度 —— 四个八度硬塞进手机，每个键只剩十来像素，根本按不准 */
const MINI_SPAN = 24;
/** 每个键位层覆盖两个八度 */
const LAYER_SPAN = 24;
const LAYERS = 2;
const MAX_VOICES = 24;
const MIN_BASE = 24; // C1
const MAX_BASE = 60; // C4
/** 瀑布的固定下落时长（毫秒）：所有条同一速度，"看落速找节奏"才成立 */
const FALL_MS = 1600;
/** 下落行程（px），与 CSS 的 rain-fall 动画一致 */
const FALL_PX = 260;
/** 从头播放时先空出的引子拍数：至少两拍，且要够一根条落完 */
function leadBeats(): number {
	return Math.max(2, Math.ceil(FALL_MS / 1000 / (60 / tempo)));
}

let schemeId = $state("standard");
let baseMidi = $state(24); // C1（默认展示四个八度 C1–C5）
/** 当前键位层：0 = 低两个八度，1 = 高两个八度 */
let layer = $state(0);
/**
 * 视野宽度（半音数）：桌面四个八度，窄屏两个八度，设置里可以切。
 * 只决定"看得到多少键"，键位映射、换层与移调都不受影响。
 */
let span = $state(
	typeof window !== "undefined" &&
		window.matchMedia("(max-width: 768px)").matches
		? MINI_SPAN
		: FULL_SPAN,
);
let volume = $state(0.75);
let wave = $state<"triangle" | "sawtooth" | "square" | "sine">("triangle");
let reverbOn = $state(true);
let sustain = $state(false);
let showSettings = $state(false);
/** 当前按下的音：midi + 来源键位标签 + 力度（0–1），力度决定按键发光与星芒大小 */
let active = $state<{ midi: number; label: string; velocity: number }[]>([]);
/** 按音高索引的发声表：模板里查力度、判断高亮都是 O(1) */
const sounding = $derived(new Map(active.map((a) => [a.midi, a])));
/** 弹奏时从琴键上飞出的音符，id 用于到时移除 */
let flying = $state<{ id: number; name: string; label: string; x: number }[]>(
	[],
);
let flySeq = 0;

const currentScheme = $derived(
	SCHEMES.find((s) => s.id === schemeId) ?? SCHEMES[0],
);

/** 白键（含其在白键序列中的下标，用于给黑键定位） */
const whiteKeys = $derived.by(() => {
	const out: { midi: number; index: number }[] = [];
	for (let m = baseMidi; m <= baseMidi + span; m++) {
		if (WHITE_SEMITONES.includes(((m % 12) + 12) % 12))
			out.push({ midi: m, index: out.length });
	}
	return out;
});

/** 黑键：left 为相对键盘宽度的百分比锚点 */
const blackKeys = $derived.by(() => {
	const whites = whiteKeys;
	const out: { midi: number; left: number }[] = [];
	if (whites.length === 0) return out;
	for (let m = baseMidi; m <= baseMidi + span; m++) {
		const semi = ((m % 12) + 12) % 12;
		if (!BLACK_SEMITONES.includes(semi)) continue;
		// 锚在它左边最近的白键右侧缝隙上
		let below = -1;
		for (let i = 0; i < whites.length; i++) {
			if (whites[i].midi < m) below = i;
		}
		if (below < 0) continue;
		out.push({ midi: m, left: ((below + 1) / whites.length) * 100 });
	}
	return out;
});

/** 当前层覆盖的起始/结束音（层间正好差两个八度） */
const layerStart = $derived(baseMidi + layer * LAYER_SPAN);
const layerEnd = $derived(layerStart + LAYER_SPAN);

/** 某个音位在当前方案下显示的键位字符（取第一个绑定；非当前层不显示） */
function labelFor(midi: number): string {
	const offset = midi - layerStart;
	if (offset < 0 || offset > LAYER_SPAN) return "";
	const hit = Object.entries(currentScheme.map).find(([, v]) => v === offset);
	return hit ? labelOf(hit[0]) : "";
}

const isActive = (midi: number): boolean => active.some((a) => a.midi === midi);
const isC = (midi: number): boolean => midi % 12 === 0;
const octaveLabel = $derived(
	`${noteName(baseMidi)} – ${noteName(baseMidi + span)}`,
);
const layerLabel = $derived(`${noteName(layerStart)} 起`);

/** 某个音在键盘上的横向位置（百分比），用于让音符从对应琴键上方弹出 */
function keyXPercent(midi: number): number {
	const whites = whiteKeys;
	const w = whites.find((k) => k.midi === midi);
	if (w && whites.length > 0) return ((w.index + 0.5) / whites.length) * 100;
	const b = blackKeys.find((k) => k.midi === midi);
	return b ? b.left : 50;
}

/** 生成一枚飞出的音符，最多同时保留 18 枚 */
function spawnFly(midi: number, label: string): void {
	const id = ++flySeq;
	flying = [
		...flying.slice(-17),
		{ id, name: noteName(midi), label, x: keyXPercent(midi) },
	];
	setTimeout(() => {
		flying = flying.filter((f) => f.id !== id);
	}, 1600);
}

/** 图例：只列当前层里出现的键位，按半音顺序 */
const legend = $derived.by(() => {
	const byOffset = new Map<number, string[]>();
	for (const [code, offset] of Object.entries(currentScheme.map)) {
		if (offset < 0 || offset > LAYER_SPAN) continue;
		const list = byOffset.get(offset) ?? [];
		list.push(labelOf(code));
		byOffset.set(offset, list);
	}
	return [...byOffset.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([offset, labels]) => ({
			offset,
			labels,
			name: noteName(layerStart + offset),
		}));
});

/* ============================================================
 * 音源引擎
 * 默认走采样音源：施坦威（AKAI 公有领域），4 个力度层，见 sample-bank.ts。
 * 样本没下完、解码失败或清单拿不到时，用振荡器现场合成的音色顶上 ——
 * 保证任何时候按下琴键都不会没声音。
 * ==========================================================*/
/** 采样音源音量基准：样本本身接近满量程，留出复音叠加的余量 */
const SAMPLE_GAIN = 0.62;
/** 每个发声单元只需要记「怎么停」—— 采样与振荡器的停止方式不同 */
type Voice = { gain: GainNode; stop: (when: number) => void };
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let wet: GainNode | null = null;
/** 总线的最后一环（压缩器）：接外部总线时用它断开自己这一段 */
let busOut: DynamicsCompressorNode | null = null;
const voices = new Map<number, Voice>();
/** 延音开启时被松开的音，等延音关闭再真正释放 */
const sustained = new Set<number>();

const bank = new PianoSampleBank();
let source = $state<"sample" | "synth">("sample");
/** 力度 0–1：决定采样选哪一层，也决定音量手感 */
let touch = $state(0.72);
let bankReady = $state(false);
let bankLoaded = $state(0);
let bankTotal = $state(0);
/** 采样整体不可用（清单拿不到）时退回合成音源 */
let bankBroken = $state(false);

/** 悬停预听：鼠标停在琴键上 220ms 后极轻地试听一次（触屏没有悬停语义，不启用） */
let previewOn = $state(false);
/** 和弦识别：同时按下三个音以上时显示和弦名 */
let chordOn = $state(true);
/** 音阶指南：把调外音在琴键上压暗 */
let scaleOn = $state(false);
let scaleId = $state(SCALES[0].id);
const scale = $derived(SCALES.find((s) => s.id === scaleId) ?? SCALES[0]);
const scalePcs = $derived(new Set(scalePitchClasses(scale.root, scale.mode)));
const chord = $derived(chordOn ? detectChord(active.map((a) => a.midi)) : null);

/** 最近按下的音高（只记手动弹的），用来和曲库开头比对 */
let recent: number[] = [];
/** 识别出"你弹出了哪首"时的一次性提示 */
let cheer = $state<{ title: string; songId: string } | null>(null);
let cheerTimer: ReturnType<typeof setTimeout> | null = null;

/** 生成一段指数衰减的噪声当作混响脉冲响应（同样是"合成"出来的）。
   参数用 BaseAudioContext：离线渲染（导出 WAV）时能照搬同一条总线 */
function makeImpulse(
	c: BaseAudioContext,
	seconds: number,
	decay: number,
): AudioBuffer {
	const len = Math.floor(c.sampleRate * seconds);
	const buf = c.createBuffer(2, len, c.sampleRate);
	for (let ch = 0; ch < 2; ch++) {
		const data = buf.getChannelData(ch);
		for (let i = 0; i < len; i++) {
			data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
		}
	}
	return buf;
}

/** 一段 80ms 白噪声缓存：琴槌、离键阻尼这类机械声都用它，避免每次新建缓冲 */
let noiseBuf: AudioBuffer | null = null;

function noiseBuffer(c: AudioContext): AudioBuffer {
	if (!noiseBuf) {
		const len = Math.floor(c.sampleRate * 0.08);
		const buf = c.createBuffer(1, len, c.sampleRate);
		const data = buf.getChannelData(0);
		for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
		noiseBuf = buf;
	}
	return noiseBuf;
}

/**
 * 机械噪声：一小段带通滤过的噪声脉冲。
 * 琴槌击弦用高频（亮、短），离键阻尼用低频（闷、更轻）。
 */
function playThump(
	c: AudioContext,
	dest: AudioNode,
	t: number,
	level: number,
	freq: number,
	dur: number,
): void {
	if (level <= 0) return;
	const src = c.createBufferSource();
	src.buffer = noiseBuffer(c);
	const band = c.createBiquadFilter();
	band.type = "bandpass";
	band.frequency.value = freq;
	band.Q.value = 0.8;
	const g = c.createGain();
	g.gain.setValueAtTime(level, t);
	g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
	src.connect(band);
	band.connect(g);
	g.connect(dest);
	src.start(t);
	src.stop(t + dur + 0.02);
}

function ensureAudio(): AudioContext | null {
	if (ctx) {
		if (ctx.state === "suspended") void ctx.resume();
		return ctx;
	}
	// 给了外部总线（可视化页）就复用它：键盘的声音会汇进同一条总线，
	// 既出扬声器，也被那边的 AnalyserNode 看见 —— 3D 地形才会跟着现场弹奏动。
	const external = bus;
	if (external) {
		ctx = external.ctx;
	} else {
		const Ctor: typeof AudioContext | undefined =
			window.AudioContext ??
			(window as unknown as { webkitAudioContext?: typeof AudioContext })
				.webkitAudioContext;
		if (!Ctor) return null;
		ctx = new Ctor();
	}
	const c = ctx;
	if (c.state === "suspended") void c.resume();

	const comp = c.createDynamicsCompressor();
	comp.threshold.value = -18;
	comp.knee.value = 24;
	comp.ratio.value = 6;
	comp.attack.value = 0.004;
	comp.release.value = 0.2;
	busOut = comp;

	master = c.createGain();
	master.gain.value = volume;

	const dry = c.createGain();
	dry.gain.value = 1;

	const verb = c.createConvolver();
	verb.buffer = makeImpulse(c, 1.8, 2.6);
	wet = c.createGain();
	wet.gain.value = reverbOn ? 0.26 : 0;

	master.connect(dry);
	dry.connect(comp);
	master.connect(verb);
	verb.connect(wet);
	wet.connect(comp);
	// 外部总线接进它的输入（顺带被它的分析器看到）；自己的总线直接进输出
	comp.connect(external ? external.input : c.destination);

	// 采样要等有 ctx 才能解码；顺带把当前音域排进下载队列
	bank.attach(c, (loaded) => {
		bankLoaded = loaded;
	});
	prewarmSamples();
	return c;
}

/** 采样：样本自带包络，这里只做起音、变调与力度补偿 */
function playSample(
	c: AudioContext,
	hit: SampleHit,
	gain: GainNode,
	velocity: number,
	t: number,
	level = 1,
): (when: number) => void {
	const node = c.createBufferSource();
	node.buffer = hit.buffer;
	// 原库按八度取样，差几个半音就用变速补回来
	node.playbackRate.value = 2 ** (hit.shift / 12);
	gain.gain.setValueAtTime(SAMPLE_GAIN * (0.7 + 0.3 * velocity) * level, t);
	node.connect(gain);
	node.start(t);
	return (when) => {
		try {
			node.stop(when);
		} catch {
			/* 已停止 */
		}
	};
}

/** 合成：两个微失谐振荡器 + 低通包络（兜底音色，也可手动选） */
function playSynth(
	c: AudioContext,
	midi: number,
	gain: GainNode,
	t: number,
	level = 1,
): (when: number) => void {
	const f = freqOf(midi);
	// 低音区单独一套参数：失谐更小、滤波更暗、额外补一个低八度正弦撑"胸腔感"
	const isBass = midi < 57;
	const filter = c.createBiquadFilter();
	filter.type = "lowpass";
	filter.Q.value = 0.9;
	// 起音亮、随后变暗，接近真实乐器的音色包络
	filter.frequency.setValueAtTime(Math.min(12000, f * (isBass ? 6 : 9)), t);
	filter.frequency.exponentialRampToValueAtTime(
		Math.max(160, f * (isBass ? 2 : 2.4)),
		t + (isBass ? 1 : 0.7),
	);

	const oscs: OscillatorNode[] = [];
	const mk = (
		type: OscillatorType,
		detune: number,
		level: number,
		octaveDown = false,
	) => {
		const o = c.createOscillator();
		o.type = type;
		o.frequency.value = octaveDown ? f / 2 : f;
		o.detune.value = detune;
		const g = c.createGain();
		g.gain.value = level;
		o.connect(g);
		g.connect(filter);
		o.start(t);
		oscs.push(o);
	};
	mk(wave, 0, 0.72);
	mk(wave === "sine" ? "triangle" : "sine", isBass ? 4 : 7, 0.42);
	if (isBass) mk("sine", 0, 0.34, true);

	filter.connect(gain);

	const peak = 0.22 * level;
	const sus = 0.13 * level;
	gain.gain.setValueAtTime(0.0001, t);
	gain.gain.exponentialRampToValueAtTime(peak, t + 0.012);
	gain.gain.exponentialRampToValueAtTime(sus, t + 0.24);

	return (when) => {
		for (const o of oscs) {
			try {
				o.stop(when);
			} catch {
				/* 已停止 */
			}
		}
	};
}

function noteOn(midi: number, label: string, velocity = touch): void {
	if (isActive(midi)) return;
	const c = ensureAudio();
	if (!c || !master) return;
	sustained.delete(midi);

	// 复音上限：偷掉最早的发声
	if (voices.size >= MAX_VOICES) {
		const oldest = voices.keys().next().value;
		if (typeof oldest === "number") release(oldest);
	}

	const t = c.currentTime;
	const gain = c.createGain();
	gain.connect(master);

	// 琴槌击弦的机械噪声：极轻的一层，让"按下"这件事更有实体感
	playThump(c, gain, t, 0.032 * velocity, midi < 57 ? 1700 : 3200, 0.05);

	const layer = bank.layerForVelocity(velocity);
	let stop: ((when: number) => void) | null = null;
	if (source === "sample" && bank.ready) {
		const hit = bank.pick(midi, layer);
		if (hit) stop = playSample(c, hit, gain, velocity, t);
		// 这个音还没解码好：插队下载，这一次先用合成音顶上
		else bank.request(midi, layer);
	}
	if (!stop) stop = playSynth(c, midi, gain, t);

	voices.set(midi, { gain, stop });
	active = [...active, { midi, label, velocity }];
	spawnFly(midi, label);
	spawnSparks(midi);
	// 只有手动弹的音参与彩蛋识别、录音与游戏判定（曲库自动播放的标签是 ▶）
	if (label !== "▶") {
		rememberNote(midi);
		recordStart(midi, velocity);
		judgePress(midi);
	}
}

/** fade 可选：滑奏换音时给一个极短淡化，避免旧音被硬切出"断"的听感 */
function release(midi: number, fade?: number): void {
	sustained.delete(midi);
	recordEnd(midi);
	const v = voices.get(midi);
	if (!v || !ctx) return;
	voices.delete(midi);
	const t = ctx.currentTime;
	const tail = fade ?? (midi < 57 ? 0.46 : 0.3); // 低音余音长一些
	// 离键的阻尼声：更闷更轻，直接进总线，免得被上面的淡出吃掉
	if (master) {
		playThump(
			ctx,
			master,
			t,
			midi < 57 ? 0.022 : 0.012,
			midi < 57 ? 700 : 1150,
			0.045,
		);
	}
	v.gain.gain.cancelScheduledValues(t);
	v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), t);
	v.gain.gain.exponentialRampToValueAtTime(0.0001, t + tail);
	v.stop(t + tail + 0.04);
	active = active.filter((a) => a.midi !== midi);
}

function noteOff(midi: number): void {
	if (sustain) {
		sustained.add(midi);
		// 视觉上仍然保持按下状态，只是声音不衰减
		active = active.filter((a) => a.midi !== midi);
		return;
	}
	release(midi);
}

function allNotesOff(): void {
	for (const midi of [...voices.keys()]) release(midi);
	sustained.clear();
}

function setSustain(next: boolean): void {
	sustain = next;
	if (!sustain) {
		for (const midi of [...sustained]) release(midi);
	}
}

/* ============================================================
 * 设置
 * ==========================================================*/
function setScheme(id: string): void {
	allNotesOff();
	schemeId = id;
}

function shiftOctave(delta: number): void {
	allNotesOff();
	baseMidi = Math.min(MAX_BASE, Math.max(MIN_BASE, baseMidi + delta * 12));
	prewarmSamples();
}

/** 切换视野宽度：窄屏两个八度更好按，桌面四个八度更够用 */
function setSpan(next: number): void {
	if (next === span) return;
	allNotesOff();
	span = next;
	prewarmSamples();
}

/** 换界面配色，并记住选择（整套 --piano-* 变量跟着换） */
function setTheme(next: "gold" | "neon"): void {
	stageTheme = next;
	savePrefs({ theme: next });
}

/** 宽松档：只判时机不判音高，开荒时先找到节奏 */
function setAssist(on: boolean): void {
	if (assistMode === on) return;
	allNotesOff();
	assistMode = on;
	savePrefs({ assist: on });
}

function setVolume(v: number): void {
	volume = v;
	if (master && ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.02);
}

function setWave(w: typeof wave): void {
	allNotesOff();
	wave = w;
}

function setReverb(on: boolean): void {
	reverbOn = on;
	if (wet && ctx)
		wet.gain.setTargetAtTime(on ? 0.26 : 0, ctx.currentTime, 0.05);
}

function setSource(next: "sample" | "synth"): void {
	allNotesOff();
	source = next;
	if (next === "sample") prewarmSamples();
}

function setTouch(v: number): void {
	touch = v;
}

/** 预热：把当前可见音域在「当前力度层」的音排进下载队列 */
function prewarmSamples(): void {
	if (source !== "sample" || !bank.ready) return;
	const layer = bank.layerForVelocity(touch);
	const targets: { midi: number; layer: PianoLayer }[] = [];
	for (let m = baseMidi; m <= baseMidi + span; m++) {
		targets.push({ midi: m, layer });
	}
	bank.prefetch(targets);
}

/** 把一组音符用到的采样插到队首，播放时不会缺音 */
function prewarmEvents(events: PianoEvent[]): void {
	if (source !== "sample" || !bank.ready) return;
	const layer = bank.layerForVelocity(touch);
	const seen = new Set<number>();
	for (const ev of events) {
		if (ev.midi === null || seen.has(ev.midi)) continue;
		seen.add(ev.midi);
		bank.request(ev.midi, layer);
	}
	prewarmSamples();
}

/* ============================================================
 * 播放：前瞻式调度 —— 每 25ms 扫一次，提前 0.6s 把音符排进去，
 * 这样 setInterval 的抖动不会让节奏不稳。
 * 曲子和录音对调度器来说是同一件事：一条 track。
 * ==========================================================*/
/** 一条可播放的轨道 */
type Track = {
	/** 曲库 id；录音为 null */
	songId: string | null;
	title: string;
	artist: string;
	events: PianoEvent[];
	/** 总长度（拍） */
	beats: number;
};

let showLibrary = $state(false);
let currentSongId = $state<string | null>(null);
/** 当前载入的轨道（曲子或录音） */
let track = $state<Track | null>(null);
let isPlaying = $state(false);
let songPos = $state(0);
let tempo = $state(100);
let playTimer: ReturnType<typeof setInterval> | null = null;
let songStart = 0;
let nextIndex = 0;
let pausedBeat = 0;
let scheduled: number[] = [];
/** 练习：A/B 循环与下一音提示 */
let loopA = $state(0);
let loopB = $state(0);
let looping = $state(false);
let hintsOn = $state(true);
let hintMidi = $state<number | null>(null);

const totalBeats = $derived(track?.beats ?? 0);
const progress = $derived(
	totalBeats > 0 ? Math.max(0, Math.min(1, songPos / totalBeats)) : 0,
);

/** 一拍多少毫秒、在跑道上占多少像素（落速固定，所以拍距只跟速度有关） */
const beatMs = $derived(60000 / Math.max(40, tempo));
const beatPx = $derived(Math.round((beatMs / FALL_MS) * FALL_PX));
/** 第几拍：用它当 {#key} 让跑道网格每拍重新对齐一次，而不是每帧去挪 */
const beatIndex = $derived(Math.floor(songPos));
const barDelayMs = $derived((((beatIndex % 4) + 4) % 4) * beatMs);

function tick(): void {
	const t = track;
	if (!isPlaying || !t) return;
	// 推进一帧刻度：让 comingKeys（即将到来的键）跟着时间重算
	rainTick += 1;
	const spb = 60 / tempo;
	const now = performance.now();
	let elapsed = (now - songStart) / 1000 / spb;
	const events = t.events;

	// A/B 循环：越过 B 点就把时间轴整体搬回 A，连同待触发的定时器与正在响的音一起清掉
	if (looping && loopB > loopA && elapsed > loopB) {
		for (const id of scheduled) window.clearTimeout(id);
		scheduled = [];
		allNotesOff();
		const len = loopB - loopA;
		songStart += len * spb * 1000;
		elapsed -= len;
		nextIndex = 0;
		while (nextIndex < events.length && events[nextIndex].at < loopA)
			nextIndex += 1;
		nextRainIndex = 0;
		while (nextRainIndex < events.length && events[nextRainIndex].at < loopA) {
			nextRainIndex += 1;
		}
	}

	while (nextIndex < events.length && events[nextIndex].at < elapsed + 0.6) {
		const ev = events[nextIndex];
		const delay = Math.max(0, songStart + ev.at * spb * 1000 - now);
		const id = window.setTimeout(() => {
			if (!isPlaying) return;
			// 判定模式下曲子不发声：只保留瀑布与提示，声音全部来自玩家
			if (ev.midi !== null && !judging) {
				// 录音回放会带上当时的力度
				noteOn(ev.midi, "▶", ev.velocity ?? touch);
				const off = window.setTimeout(
					() => release(ev.midi),
					Math.max(60, ev.dur * spb * 1000),
				);
				scheduled.push(off);
			}
		}, delay);
		scheduled.push(id);
		nextIndex += 1;
	}

	// 视觉条在"还差 FALL_MS 毫秒"时进场，于是每根条的下落时长都一样 —— 落速固定，
	// 瀑布才是等速的，"看落速找节奏"这件事才成立。
	// 注意 elapsed 与 at 的单位都是「拍」，所以毫秒要折算成拍（这里之前就错了一次：
	// 直接拿毫秒数当拍用，100 BPM 下实际只提前了 1.08 秒）。
	const fallBeats = FALL_MS / 1000 / spb;
	while (
		nextRainIndex < events.length &&
		events[nextRainIndex].at < elapsed + fallBeats
	) {
		const ev = events[nextRainIndex];
		nextRainIndex += 1;
		if (ev.midi === null || ev.at < elapsed - 0.1) continue;
		const delayMs = songStart + ev.at * spb * 1000 - now;
		spawnRain(ev.midi, Math.min(FALL_MS, Math.max(420, delayMs)), ev.dur * spb);
	}

	// 下一音提示：找到第一个还没响的音，提前一点告诉自己要按哪颗键
	if (hintVisible) {
		let hint: number | null = null;
		for (let i = Math.max(0, nextIndex - 12); i < events.length; i++) {
			const ev = events[i];
			if (ev.midi !== null && ev.at > elapsed + 0.02) {
				hint = ev.midi;
				break;
			}
		}
		hintMidi = hint;
	} else {
		hintMidi = null;
	}

	// 判定模式：过了窗口还没人按的音算漏
	if (judging && chart.length > 0) {
		const seconds = elapsed * spb;
		let missedMidi: number | null = null;
		while (
			missIndex < chart.length &&
			chart[missIndex].time < seconds - windows.ok
		) {
			if (chart[missIndex].state === "pending") {
				chart[missIndex].state = "missed";
				judge = applyGrade(judge, "miss");
				if (missedMidi === null) missedMidi = chart[missIndex].midi;
			}
			missIndex += 1;
		}
		// 只标第一颗漏掉的键：连漏时闪一排在视觉上反而是噪音
		if (missedMidi !== null) {
			markMiss(missedMidi);
			spawnTrace(missedMidi, "miss");
		}
	}

	// 长音：按到尾巴算过关，提前松手算「断」
	if (judging && holds.size > 0) {
		const seconds = elapsed * spb;
		for (const [midi, note] of [...holds]) {
			const verdict = holdVerdict(note, seconds);
			const held = active.some((a) => a.midi === midi);
			if (held) {
				if (verdict === "ok") {
					holds.delete(midi);
					holdingKeys = holdingKeys.filter((m) => m !== midi);
					spawnSparks(midi);
				}
				continue;
			}
			holds.delete(midi);
			holdingKeys = holdingKeys.filter((m) => m !== midi);
			if (verdict === "broken") {
				judge = applyGrade(judge, "broken");
				markMiss(midi, "broken");
			}
		}
	}

	songPos = elapsed;
	if (!looping && elapsed > totalBeats + 0.6) {
		const wasJudging = judging;
		stopPlayback();
		songPos = 0;
		pausedBeat = 0;
		// 一局跑完就出结算
		if (wasJudging) finishGame();
	}
}

function stopPlayback(reset = true): void {
	if (playTimer) {
		clearInterval(playTimer);
		playTimer = null;
	}
	for (const id of scheduled) window.clearTimeout(id);
	scheduled = [];
	clearVisuals();
	// 停播时把长音状态一并清掉：否则暂停会被当成"松手"，白记一串「断」
	holds.clear();
	holdingKeys = [];
	allNotesOff();
	isPlaying = false;
	hintMidi = null;
	if (reset) {
		songPos = 0;
		pausedBeat = 0;
	}
}

/**
 * 把「能弹的键位层」也对到曲子上。
 *
 * 视野（span）只决定"看得到多少键"，真正按得响的只有当前那一层（两个八度）：
 * 默认层是 C1–C3，而曲库全在 C3–G5，不挪层的话瀑布照常落在琴键上、
 * 但你按什么都是错音（实测盲按 26 次 0 命中 / 全错音）。
 * 当前层已能覆盖大部分音时不动它，免得覆盖用户手选的层。
 */
function alignLayer(notes: number[], keepIfCovered = 0.6): void {
	if (notes.length === 0) return;
	const coveredBy = (index: number) => {
		const start = baseMidi + index * LAYER_SPAN;
		return notes.filter((m) => m >= start && m <= start + LAYER_SPAN).length;
	};
	if (coveredBy(layer) / notes.length >= keepIfCovered) return;
	let best = layer;
	let bestCount = -1;
	for (let i = 0; i < LAYERS; i += 1) {
		const count = coveredBy(i);
		if (count > bestCount) {
			bestCount = count;
			best = i;
		}
	}
	layer = best;
}

/** 播放前把琴键音域挪到能覆盖这段音乐的位置（整八度挪，不改音高） */
function fitEventsToRange(events: PianoEvent[]): void {
	const notes: number[] = [];
	for (const e of events) {
		if (e.midi !== null) notes.push(e.midi);
	}
	if (notes.length === 0) return;
	const min = Math.min(...notes);
	const max = Math.max(...notes);
	// 比视野还宽（窄屏两八度装不下四个八度的曲子）：把中点对到视野中心
	if (max - min > span) {
		const center = Math.round((min + max) / 2);
		const snapped = Math.floor((center - span / 2) / 12) * 12;
		baseMidi = Math.min(MAX_BASE, Math.max(MIN_BASE, snapped));
	} else {
		while (max > baseMidi + span && baseMidi < MAX_BASE) baseMidi += 12;
		while (min < baseMidi && baseMidi > MIN_BASE) baseMidi -= 12;
	}
	alignLayer(notes);
}

/** 载入并播放一条轨道（曲子或录音） */
function playTrack(next: Track, from = 0): void {
	stopPlayback(false);
	track = next;
	currentSongId = next.songId;
	fitEventsToRange(next.events);
	prewarmEvents(next.events);
	const spb = 60 / tempo;
	// songStart 重设成"现在 - from"，于是 elapsed 是从 from 起算的曲内绝对时间，
	// 与谱面的绝对秒数天然对齐 —— 暂停再继续不需要额外校正谱面时间轴。
	songStart = performance.now() - from * spb * 1000;
	nextIndex = 0;
	while (nextIndex < next.events.length && next.events[nextIndex].at < from) {
		nextIndex += 1;
	}
	nextRainIndex = 0;
	while (
		nextRainIndex < next.events.length &&
		next.events[nextRainIndex].at < from
	) {
		nextRainIndex += 1;
	}
	songPos = from;
	isPlaying = true;
	if (!playTimer) playTimer = setInterval(tick, 25);
	tick();
}

/** 曲库的曲子 → 轨道 */
function songTrack(song: PianoSong): Track {
	return {
		songId: song.id,
		title: song.title,
		artist: song.artist,
		events: parseMelody(song.melody),
		beats: songBeats(song),
	};
}

function pausePlayback(): void {
	if (!isPlaying) return;
	pausedBeat = Math.min(songPos, totalBeats);
	stopPlayback(false);
}

/** 继续播放当前轨道 */
function resumeTrack(): void {
	if (!track) return;
	playTrack(track, pausedBeat >= totalBeats ? 0 : pausedBeat);
}

/** 点曲库：同一首则播放/暂停切换，换曲则从头开始；开始播了就把曲库收起来，好看见琴键 */
function toggleSong(song: PianoSong): void {
	if (track?.songId === song.id) {
		if (isPlaying) pausePlayback();
		else resumeTrack();
		return;
	}
	// 判定进行中换歌：等于用新曲子重新开一局。
	// 否则谱面（chart）与漏音扫描器还指着上一首，之后的判定与分数全是错的。
	if (judging) {
		track = songTrack(song);
		startGame(gameMode);
		return;
	}
	pausedBeat = 0;
	clearLoop();
	playTrack(songTrack(song), -leadBeats());
	showLibrary = false;
}

/* ── 练习：A/B 循环与下一音提示 ── */
function setLoopA(): void {
	loopA = Math.max(0, Math.min(songPos, totalBeats));
	if (loopB <= loopA) loopB = Math.min(totalBeats, loopA + 4);
	looping = loopB > loopA;
}

function setLoopB(): void {
	loopB = Math.max(loopA + 0.5, Math.min(songPos, totalBeats));
	looping = loopB > loopA;
}

function clearLoop(): void {
	loopA = 0;
	loopB = 0;
	looping = false;
}

/* ============================================================
 * 节奏游戏：谱面交给判定引擎，按时间差给分
 * 跟弹 / 独奏都不自动发声 —— 曲子只提供瀑布与提示，声音全来自你
 * ==========================================================*/
type GameMode = "off" | "follow" | "solo";

let gameMode = $state<GameMode>("off");
/** 上次用的模式：一键开局的默认值 */
let lastGameMode = $state<"follow" | "solo">("follow");
let judge = $state<JudgeState>(newJudgeState());
let showResult = $state(false);
let countdown = $state(0);
/** 判定提示可以叠着显示 —— 快速连打时只显示最后一个，等于什么都没看见 */
let flashes = $state<{ id: number; grade: Grade; text: string }[]>([]);
/** 判定窗口档位 */
let gameWindow = $state<WindowPreset>("normal");
const windows = $derived(WINDOW_PRESETS[gameWindow]);
/** 漏掉的音：在对应琴键上闪一下红圈，让人知道自己漏在哪 */
let missKey = $state<number | null>(null);
let missKeyTimer: ReturnType<typeof setTimeout> | null = null;
/** 连击里程碑（10 / 25 / 50 / 100）的庆祝 */
let comboMilestone = $state<{ value: number; id: number } | null>(null);
/** 本局是否刷新了纪录 */
let newRecord = $state(false);
/** 宽松档：只看时间不看音高，用来开荒新曲子 */
let assistMode = $state(false);
/** 正在按住的长音（按下的 midi → 谱面里的那个音） */
const holds = new Map<number, ChartNote>();
/** 按住中的琴键，用来在键上画呼吸圈 */
let holdingKeys = $state<number[]>([]);
/** 当前"曲子 + 模式 + 窗口"下的最佳成绩 */
let best = $state<BestScore | null>(null);
/** 结算里的分数滚动值：揭开时数上去，比直接蹦出一个数字有仪式感 */
let scoreShown = $state(0);
/** 判定线上一闪而过的痕迹：命中留金痕、漏掉留灰痕 */
let traces = $state<{ id: number; x: number; grade: Grade }[]>([]);
let traceSeq = 0;
/** 谱面是纯数据、不参与渲染，所以不用 $state */
let chart: ChartNote[] = [];
let missIndex = 0;
let flashSeq = 0;
let milestoneSeq = 0;
let countdownTimer: ReturnType<typeof setInterval> | null = null;

const judging = $derived(gameMode !== "off");
/** 独奏模式连"下一音"提示都关掉，只靠瀑布自己看 */
const hintVisible = $derived(hintsOn && gameMode !== "solo");
const result = $derived(showResult ? summarize(judge) : null);
const accNow = $derived(accuracy(judge));
const scoreKey = $derived(
	bestKey(track?.songId ?? "take", gameMode, gameWindow),
);

/**
 * 开局准备卡的内容：倒计时那三秒里，把"这首曲子要按哪些键"先说清楚 ——
 * 比只飘一个数字有用得多（层已经在这之前对齐过了）。
 */
const readyInfo = $derived.by(() => {
	const t = track;
	if (!t || !judging) return null;
	const midis = [
		...new Set(
			t.events.filter((e) => e.midi !== null).map((e) => e.midi as number),
		),
	].sort((a, b) => a - b);
	if (midis.length === 0) return null;
	const keys = [...new Set(midis.map((m) => labelFor(m)).filter(Boolean))];
	const info = t.songId ? songInfo.get(t.songId) : undefined;
	const stars = info?.stars ?? difficultyOf(t.events, 60 / tempo).stars;
	return {
		title: t.title,
		meta: `${t.artist} · ${tempo} BPM · 难度 ${starText(stars)} · ${midis.length} 个音`,
		range: `${noteName(midis[0])} – ${noteName(midis[midis.length - 1])}`,
		keys: keys.join(" "),
	};
});

/** 结算明细的顺序与标签（和判定档位一一对应） */
const RESULT_ROWS: { grade: Grade; label: string }[] = [
	{ grade: "perfect", label: "完美" },
	{ grade: "good", label: "好" },
	{ grade: "ok", label: "差" },
	{ grade: "wrong", label: "错音" },
	{ grade: "miss", label: "漏" },
	{ grade: "broken", label: "断" },
];

/** 各档的标识色：判定提示、明细条、判定线痕迹共用一套，免得各写各的 */
const GRADE_COLOR: Record<Grade, string> = {
	perfect: "var(--piano-accent)",
	good: "#7fd2e8",
	ok: "#c9c2b4",
	wrong: "#ff9b8a",
	miss: "#8d867e",
	broken: "#ffb27a",
};

/** 明细条的长度：按各类占比画，非零至少给一点宽度免得看不见 */
function resultBarWidth(count: number): number {
	const total = RESULT_ROWS.reduce(
		(sum, row) => sum + judge.counts[row.grade],
		0,
	);
	if (total === 0) return 0;
	if (count === 0) return 0;
	return Math.max(6, Math.round((count / total) * 100));
}

/** 判定线上的痕迹：命中金光、漏音灰痕，落到对应琴键的位置 */
function spawnTrace(midi: number, grade: Grade): void {
	const id = ++traceSeq;
	traces = [...traces.slice(-14), { id, x: keyXPercent(midi), grade }];
	window.setTimeout(() => {
		traces = traces.filter((t) => t.id !== id);
	}, 520);
}

/** 结算分数滚动的令牌：自增一次就让上一轮循环失效 */
let scoreRollToken = 0;

/** 停掉正在滚的分数并归零（退出、重开时调用） */
function stopScoreRoll(): void {
	scoreRollToken += 1;
	scoreShown = 0;
}

/**
 * 结算里的分数从 0 滚到目标值（约 0.7 秒），给结果一个"揭晓"的过程。
 * 用令牌而不是取消 rAF：滚动途中退出或重开时，旧循环必须自己停下 ——
 * 否则它会继续往 scoreShown 里写上一局的数字。
 */
function countUpTo(target: number): void {
	const token = ++scoreRollToken;
	scoreShown = 0;
	const start = performance.now();
	const step = (now: number): void => {
		if (token !== scoreRollToken) return;
		const p = Math.min(1, (now - start) / 700);
		scoreShown = Math.round(target * (1 - (1 - p) ** 3));
		if (p < 1) requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
}

function refreshBest(): void {
	best = gameMode === "off" ? null : loadBest(scoreKey);
}

function flashJudge(grade: Grade): void {
	const id = ++flashSeq;
	// 最多留三条，够看清连打时的判定，又不会糊成一团
	flashes = [...flashes.slice(-2), { id, grade, text: GRADE_LABEL[grade] }];
	window.setTimeout(() => {
		flashes = flashes.filter((f) => f.id !== id);
	}, 680);
}

/** 漏音/断：提示 + 在那一颗琴键上闪红圈（默认「漏」，长音松早了传「断」） */
function markMiss(midi: number, grade: Grade = "miss"): void {
	flashJudge(grade);
	missKey = midi;
	if (missKeyTimer) clearTimeout(missKeyTimer);
	missKeyTimer = window.setTimeout(() => {
		missKey = null;
	}, 460);
}

/** 连击到 10 / 25 / 50 / 100 时给一次庆祝 */
function celebrate(combo: number): void {
	if (combo !== 10 && combo !== 25 && combo !== 50 && combo !== 100) return;
	const id = ++milestoneSeq;
	comboMilestone = { value: combo, id };
	window.setTimeout(() => {
		if (comboMilestone?.id === id) comboMilestone = null;
	}, 900);
}

function clearCountdown(): void {
	if (countdownTimer) {
		clearInterval(countdownTimer);
		countdownTimer = null;
	}
	countdown = 0;
}

/** 开一局：先来 3 秒倒计时，再从曲首播这条轨道 */
function startGame(mode: GameMode): void {
	if (mode === "off") {
		exitGame();
		return;
	}
	const next = track;
	if (!next) {
		recStatus = "先去曲库选一首曲子";
		clearStatusLater();
		showLibrary = true;
		return;
	}
	lastGameMode = mode;
	savePrefs({ mode });
	// 开局入口在设置面板里，不收起的话整局都被抽屉挡着（实测截图里正是如此）
	showSettings = false;
	showLibrary = false;
	gameMode = mode;
	showResult = false;
	newRecord = false;
	judge = newJudgeState();
	flashes = [];
	comboMilestone = null;
	missKey = null;
	traces = [];
	stopScoreRoll();
	holds.clear();
	holdingKeys = [];
	clearLoop();
	stopPlayback();
	// 先把音域与可弹层对齐：倒计时里的"要用的键"才报得准，也开始就落在对的地方
	fitEventsToRange(next.events);
	chart = buildChart(next.events, 60 / tempo);
	missIndex = 0;
	refreshBest();
	// 先清掉上一局的倒计时（它会把 countdown 归零），再设新的一轮
	clearCountdown();
	countdown = 3;
	countdownTimer = setInterval(() => {
		countdown -= 1;
		if (countdown > 0) return;
		clearCountdown();
		// 倒计时期间可能调过速度，正式开跑前按当前速度重建谱面
		chart = buildChart(next.events, 60 / tempo);
		missIndex = 0;
		playTrack(next, -leadBeats());
	}, 800);
}

/** 一键开局：没选曲子就去曲库，选了就按上次的模式直接开跑 */
function quickGame(): void {
	if (!track) {
		recStatus = "先去曲库选一首曲子";
		clearStatusLater();
		showLibrary = true;
		return;
	}
	startGame(gameMode === "off" ? lastGameMode : gameMode);
}

function exitGame(): void {
	clearCountdown();
	gameMode = "off";
	showResult = false;
	flashes = [];
	comboMilestone = null;
	missKey = null;
	traces = [];
	stopScoreRoll();
	holds.clear();
	holdingKeys = [];
	stopPlayback();
}

/** 退出判定，按原样把这首放一遍（想先听听原曲长什么样） */
function listenAgain(): void {
	exitGame();
	if (track) playTrack(track, -leadBeats());
}

/** 一局跑完：出结算并记成绩 */
function finishGame(): void {
	const sum = summarize(judge);
	newRecord = saveBest(scoreKey, {
		score: sum.score,
		rank: sum.rank,
		acc: sum.acc,
		maxCombo: sum.maxCombo,
		at: Date.now(),
	});
	best = loadBest(scoreKey);
	showResult = true;
	countUpTo(sum.score);
}

/** 手动按键 → 判定（跟弹 / 独奏下生效） */
function judgePress(midi: number): void {
	if (!judging || !isPlaying || chart.length === 0) return;
	const at = (performance.now() - songStart) / 1000;
	const { note, grade } = resolvePress(chart, midi, at, windows, assistMode);
	// 宽松档下"按了没有对应音符的键"不算错：开荒时不至于一按就断连击
	if (assistMode && !note) return;
	judge = applyGrade(judge, grade);
	flashJudge(grade);
	spawnTrace(midi, grade);
	// 长音：先记下来，等松开（或按到尾巴）再结算
	if (note && isHold(note)) {
		holds.set(midi, note);
		if (!holdingKeys.includes(midi)) holdingKeys = [...holdingKeys, midi];
	}
	if (grade !== "wrong" && grade !== "miss") celebrate(judge.combo);
}

/* ============================================================
 * 录音 / 回放 / 导出 / 分享
 * 录下来的音存成「拍 + 音高 + 时长 + 力度」，于是回放能直接复用上面的调度器，
 * 导出则把同一条音频总线在 OfflineAudioContext 里重搭一遍。
 * ==========================================================*/
let recording = $state(false);
let recCount = $state(0);
let recSeconds = $state(0);
/** 最近一次录完的演奏 */
let take = $state<Take | null>(null);
/** 录音/导出/分享共用的一行状态文案 */
let recStatus = $state<string | null>(null);
let recNotes: RecordedNote[] = [];
let recStart = 0;
let recTimer: ReturnType<typeof setInterval> | null = null;
/** 正在按、还没松开的音：松开时回填时长 */
const openNotes = new Map<number, RecordedNote>();

const takeLabel = $derived(
	take
		? `${take.notes.length} 个音 · ${Math.round(takeBeats(take.notes))} 拍`
		: "",
);

function clearStatusLater(): void {
	window.setTimeout(() => {
		recStatus = null;
	}, 3600);
}

function startRecording(): void {
	stopPlayback();
	recNotes = [];
	openNotes.clear();
	recCount = 0;
	recSeconds = 0;
	recStart = performance.now();
	recording = true;
	recTimer = setInterval(() => {
		recSeconds = Math.round((performance.now() - recStart) / 100) / 10;
	}, 200);
}

function stopRecording(): void {
	if (!recording) return;
	recording = false;
	if (recTimer) {
		clearInterval(recTimer);
		recTimer = null;
	}
	const end = secondsToBeats((performance.now() - recStart) / 1000, tempo);
	for (const note of openNotes.values()) {
		note.dur = Math.max(0.1, end - note.at);
	}
	openNotes.clear();
	take = recNotes.length > 0 ? { notes: recNotes, tempo } : null;
	recStatus = take ? `录下 ${take.notes.length} 个音` : "没录到音，再试一次";
	clearStatusLater();
}

function toggleRecord(): void {
	if (recording) stopRecording();
	else startRecording();
}

/** 起音时记一笔（只在录音中，且不是曲库自动播放） */
function recordStart(midi: number, velocity: number): void {
	if (!recording) return;
	const at = secondsToBeats((performance.now() - recStart) / 1000, tempo);
	const note: RecordedNote = { at, dur: 0.3, midi, velocity };
	recNotes.push(note);
	openNotes.set(midi, note);
	recCount = recNotes.length;
}

/** 松键时回填时长 */
function recordEnd(midi: number): void {
	const note = openNotes.get(midi);
	if (!note) return;
	openNotes.delete(midi);
	const end = secondsToBeats((performance.now() - recStart) / 1000, tempo);
	note.dur = Math.max(0.1, end - note.at);
}

/** 录音 → 轨道 */
function takeTrack(): Track | null {
	if (!take || take.notes.length === 0) return null;
	return {
		songId: null,
		title: "我的演奏",
		artist: takeLabel,
		events: notesToEvents(take.notes),
		beats: takeBeats(take.notes),
	};
}

function playTake(): void {
	const next = takeTrack();
	if (!next || !take) return;
	// 还原录制时的速度，节奏才不会跑
	tempo = take.tempo;
	playTrack(next, -leadBeats());
}

/**
 * 离线渲染成 WAV：把实时那条总线（干声 + 混响 → 压缩器）在 OfflineAudioContext 里
 * 原样重建一遍，再逐音排进去。样本先经 bank.ensure 补齐，缺样本时用合成音兜底。
 */
async function renderTakeWav(next: Track): Promise<Blob | null> {
	const c = ensureAudio();
	if (!c) return null;
	const spb = 60 / tempo;
	const seconds = next.beats * spb + 2.6; // 留出尾音与混响
	const off = new OfflineAudioContext(
		2,
		Math.ceil(seconds * c.sampleRate),
		c.sampleRate,
	);

	const master = off.createGain();
	master.gain.value = volume;
	const comp = off.createDynamicsCompressor();
	comp.threshold.value = -18;
	comp.knee.value = 24;
	comp.ratio.value = 6;
	comp.attack.value = 0.004;
	comp.release.value = 0.2;
	const dry = off.createGain();
	dry.gain.value = 1;
	const verb = off.createConvolver();
	verb.buffer = makeImpulse(off, 1.8, 2.6);
	const wet = off.createGain();
	wet.gain.value = reverbOn ? 0.26 : 0;
	master.connect(dry);
	dry.connect(comp);
	master.connect(verb);
	verb.connect(wet);
	wet.connect(comp);
	comp.connect(off.destination);

	const notes = next.events.filter((e) => e.midi !== null);
	let done = 0;
	for (const ev of notes) {
		const midi = ev.midi as number;
		const velocity = ev.velocity ?? touch;
		const at = Math.max(0, ev.at * spb);
		const rel = at + Math.max(0.08, ev.dur * spb);
		const tail = midi < 57 ? 0.46 : 0.3;
		const gain = off.createGain();
		gain.connect(master);

		const hit =
			source === "sample" && bank.ready
				? await bank.ensure(midi, bank.layerForVelocity(velocity))
				: null;
		done += 1;
		recStatus = `取样本 ${done}/${notes.length}`;

		if (hit) {
			const node = off.createBufferSource();
			node.buffer = hit.buffer;
			node.playbackRate.value = 2 ** (hit.shift / 12);
			const level = SAMPLE_GAIN * (0.7 + 0.3 * velocity);
			gain.gain.setValueAtTime(level, at);
			gain.gain.setValueAtTime(level, rel);
			gain.gain.exponentialRampToValueAtTime(0.0001, rel + tail);
			node.connect(gain);
			node.start(at);
			node.stop(rel + tail + 0.04);
		} else {
			// 兜底：两个微失谐振荡器 + 低通包络（离线版）
			const f = freqOf(midi);
			const filter = off.createBiquadFilter();
			filter.type = "lowpass";
			filter.frequency.setValueAtTime(Math.min(12000, f * 6), at);
			filter.frequency.exponentialRampToValueAtTime(
				Math.max(160, f * 2.4),
				at + 0.7,
			);
			const oscs: [OscillatorType, number, number][] = [
				["triangle", 0, 0.72],
				["sine", 7, 0.42],
			];
			for (const [type, detune, level] of oscs) {
				const osc = off.createOscillator();
				osc.type = type;
				osc.frequency.value = f;
				osc.detune.value = detune;
				const g = off.createGain();
				g.gain.value = level * 0.9 * velocity;
				osc.connect(g);
				g.connect(filter);
				osc.start(at);
				osc.stop(rel + tail + 0.04);
			}
			filter.connect(gain);
			const peak = 0.22 * (0.7 + 0.3 * velocity);
			gain.gain.setValueAtTime(0.0001, at);
			gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
			gain.gain.exponentialRampToValueAtTime(peak * 0.6, at + 0.24);
			gain.gain.setValueAtTime(peak * 0.6, rel);
			gain.gain.exponentialRampToValueAtTime(0.0001, rel + tail);
		}
	}

	recStatus = "正在渲染…";
	const rendered = await off.startRendering();
	return encodeWav(rendered);
}

async function exportTake(): Promise<void> {
	const next = takeTrack();
	if (!next) return;
	recStatus = "准备导出…";
	try {
		const blob = await renderTakeWav(next);
		if (!blob) {
			recStatus = "渲染失败，先弹几个音试试";
			clearStatusLater();
			return;
		}
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
		link.href = url;
		link.download = `键盘钢琴-${stamp}.wav`;
		link.click();
		URL.revokeObjectURL(url);
		recStatus = `已导出 WAV（${Math.round(blob.size / 1024)} KB）`;
	} catch {
		recStatus = "导出失败";
	}
	clearStatusLater();
}

async function shareTake(): Promise<void> {
	if (!take) return;
	const hash = encodeTake(take);
	if (!hash) {
		recStatus = "这段太长，链接塞不下，请改用导出 WAV";
		clearStatusLater();
		return;
	}
	try {
		await navigator.clipboard.writeText(`${location.origin}/piano/${hash}`);
		recStatus = "分享链接已复制";
	} catch {
		location.hash = hash;
		recStatus = "链接已写进地址栏";
	}
	clearStatusLater();
}

/* ============================================================
 * 舞台视觉：落下的音符条 + 命中星芒 + 光带
 * 音符条由播放调度器提前 1.2 秒生成（比发声早 0.6 秒），
 * 这样条子有足够时间"落"下来，看起来像瀑布而不是闪现
 * ==========================================================*/
type RainBar = {
	id: number;
	x: number;
	height: number;
	dur: number;
	midi: number;
	/** 这个音对应的琴键字符 —— 条上就靠它告诉你"该按哪颗键"（不在当前层时为空） */
	label: string;
	/** 落到位（= 该按下去的时刻）的绝对时间，用来提前点亮琴键 */
	landAt: number;
};
type Spark = {
	id: number;
	x: number;
	tx: number;
	ty: number;
	delay: number;
	size: number;
};

let stageTheme = $state<"gold" | "neon">("gold");
let rain = $state<RainBar[]>([]);
let sparks = $state<Spark[]>([]);
let rainSeq = 0;
let sparkSeq = 0;
let nextRainIndex = 0;
let rainTimers: number[] = [];
/** 调度器每 25ms 自增，给"即将到来的键"这类跟随时间的派生值一个重算的节拍 */
let rainTick = $state(0);

/** 生成一根落下的音符条：dur 毫秒后落到位，holdSec 是它要按住多久 */
function spawnRain(midi: number, durMs: number, holdSec = 0): void {
	const id = ++rainSeq;
	rain = [
		...rain.slice(-46),
		{
			id,
			x: keyXPercent(midi),
			// 条长表示时值，与下落时间无关 —— 同一个音每次看起来都一样长
			height: 18 + Math.min(120, Math.max(0, holdSec) * 130),
			dur: durMs,
			midi,
			label: labelFor(midi),
			landAt: performance.now() + durMs,
		},
	];
	window.setTimeout(() => {
		rain = rain.filter((r) => r.id !== id);
	}, durMs + 260);
}

/** 命中星芒：以对应琴键为圆心径向迸发 */
function spawnSparks(midi: number): void {
	if (sparkCount <= 0) return;
	const x = keyXPercent(midi);
	const batch: Spark[] = Array.from({ length: sparkCount }, (_, i) => {
		const angle =
			((360 / sparkCount) * i + Math.random() * 24) * (Math.PI / 180);
		const dist = 22 + Math.random() * 34;
		return {
			id: ++sparkSeq,
			x,
			tx: Math.cos(angle) * dist,
			ty: Math.sin(angle) * dist * 0.7,
			delay: Math.random() * 70,
			size: 3 + Math.random() * 4,
		};
	});
	sparks = [...sparks.slice(-160), ...batch];
	const ids = new Set(batch.map((s) => s.id));
	window.setTimeout(() => {
		sparks = sparks.filter((s) => !ids.has(s.id));
	}, 1100);
}

function clearVisuals(): void {
	for (const id of rainTimers) window.clearTimeout(id);
	rainTimers = [];
	rain = [];
	sparks = [];
	nextRainIndex = 0;
}

let sparkCount = $state(10);

/** 光带强度：按同时发声的音数算，0–1 */
const power = $derived(Math.min(1, active.length / 6));

/**
 * 即将落到的音：提前把对应的琴键点亮，给人留出"去找那颗键"的时间 ——
 * 这是键位提示的另一半（另一半写在瀑布条上）。
 * rainTick 由播放调度器每 25ms 推进一次，所以这里会跟着重算。
 */
const comingKeys = $derived.by(() => {
	void rainTick;
	const now = performance.now();
	const set = new Set<number>();
	for (const r of rain) {
		// 只点亮"这一层按得到"的条：按不到的音（is-blank）重描一圈只是噪音
		if (!r.label) continue;
		const left = r.landAt - now;
		if (left < 900 && left > -60) set.add(r.midi);
	}
	return set;
});

/* ============================================================
 * 电脑键盘输入
 * ==========================================================*/
/**
 * 焦点在"要打字"的地方时不要抢键：站内搜索框每一页都有，
 * 若在这里 preventDefault，搜索框里就既没字、又冒出琴声。
 * range / checkbox 这类不算（滑杆后面还要能继续按键弹琴）。
 */
function isTypingTarget(target: EventTarget | null): boolean {
	const el = target as HTMLElement | null;
	if (!el) return false;
	if (el.isContentEditable) return true;
	if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
	if (el.tagName !== "INPUT") return false;
	const type = (el as HTMLInputElement).type;
	return ![
		"range",
		"checkbox",
		"radio",
		"button",
		"submit",
		"reset",
		"color",
		"file",
	].includes(type);
}

function onKeyDown(e: KeyboardEvent): void {
	if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
	// 曲库开着时，↑ ↓ / 回车 / Esc 先归曲库用 —— 放在输入框判断之前，
	// 所以在搜索框里也能直接选曲（字母仍然照常输入）
	if (showLibrary && songListKeyDown(e)) {
		e.preventDefault();
		return;
	}
	if (isTypingTarget(e.target)) return;

	// 空格：延音
	if (e.code === "Space") {
		e.preventDefault();
		if (!sustain) setSustain(true);
		return;
	}
	// [ ]：在两层键位之间切换（低音区 / 高音区）
	if (e.code === "BracketLeft") {
		e.preventDefault();
		allNotesOff();
		layer = Math.max(0, layer - 1);
		return;
	}
	if (e.code === "BracketRight") {
		e.preventDefault();
		allNotesOff();
		layer = Math.min(LAYERS - 1, layer + 1);
		return;
	}
	// ↑ ↓：整体移调
	if (e.code === "ArrowUp") {
		e.preventDefault();
		shiftOctave(1);
		return;
	}
	if (e.code === "ArrowDown") {
		e.preventDefault();
		shiftOctave(-1);
		return;
	}

	const offset = currentScheme.map[e.code];
	if (offset === undefined) return;
	const midi = layerStart + offset;
	if (midi < layerStart || midi > layerEnd) return;
	e.preventDefault();
	noteOn(midi, labelOf(e.code));
}

function onKeyUp(e: KeyboardEvent): void {
	// 这里刻意不判 isTypingTarget：无论焦点跳到哪，按下的键都得能松开，
	// 否则从页面上按下、再点进搜索框松开，会留一个按住的音。
	if (e.code === "Space") {
		if (sustain) setSustain(false);
		return;
	}
	const offset = currentScheme.map[e.code];
	if (offset === undefined) return;
	const midi = layerStart + offset;
	if (midi < layerStart || midi > layerEnd) return;
	e.preventDefault();
	// 延音期间可能有别的键接管了同一音，这里只在没有其他声源时保持
	if (sustain) {
		const stillHeld = Object.entries(currentScheme.map).some(
			([code, off]) =>
				code !== e.code && baseMidi + off === midi && isActive(midi),
		);
		if (!stillHeld) noteOff(midi);
		return;
	}
	noteOff(midi);
}

/* ============================================================
 * 鼠标 / 触摸输入
 * 每根手指（pointerId）单独记住自己按的是哪个音。之前用一个全局布尔，
 * 结果多指和弦会被掐断——抬起任意一根手指就把所有音关掉。
 * 滑奏只在"同一根手指移到了别的键"时才触发。
 * ==========================================================*/
/** pointerId → 正在按的音高 */
const pointers = new Map<number, number>();

/** 鼠标/触摸的力度：点在琴键靠下的位置更响（和真钢琴的手感一致） */
function pointerVelocity(e: PointerEvent): number {
	const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect();
	if (!rect || rect.height <= 0) return touch;
	const rel = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
	return Math.min(1, Math.max(0.3, 0.35 + rel * 0.75));
}

function pressPointer(e: PointerEvent, midi: number): void {
	e.preventDefault();
	// 不使用 setPointerCapture：否则 pointerenter 不会派发到别的琴键上滑奏会失效
	pointers.set(e.pointerId, midi);
	noteOn(midi, labelFor(midi) || "指针", pointerVelocity(e));
}

function hoverPointer(e: PointerEvent, midi: number): void {
	const current = pointers.get(e.pointerId);
	if (current === undefined || current === midi) return;
	// 滑奏：上一根手指按住的音快速淡掉（14ms 交叉淡化，不是硬切），再起新音
	release(current, 0.014);
	pointers.set(e.pointerId, midi);
	noteOn(midi, labelFor(midi) || "指针", pointerVelocity(e));
}

function releasePointer(e: PointerEvent, midi: number): void {
	e.preventDefault();
	const current = pointers.get(e.pointerId);
	pointers.delete(e.pointerId);
	noteOff(current ?? midi);
}

/** 指针在窗口外抬起、或被系统取消时，只放掉这一根手指对应的音 */
function releasePointerGlobal(e: PointerEvent): void {
	const current = pointers.get(e.pointerId);
	if (current === undefined) return;
	pointers.delete(e.pointerId);
	noteOff(current);
}

/** 失焦：全部停掉并清空手指追踪 */
function releaseAllPointers(): void {
	pointers.clear();
	allNotesOff();
	stopPreview(0.05);
}

/* ============================================================
 * 悬停预听：鼠标停在琴键上 220ms，用很轻的音试听一次
 * 触屏没有"悬停"这个动作，所以只在鼠标/触控板上生效，且默认关闭。
 * ==========================================================*/
let previewVoice: { gain: GainNode; stop: (when: number) => void } | null =
	null;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let previewMidi: number | null = null;

function stopPreview(fade = 0.12): void {
	if (!previewVoice || !ctx) return;
	const { gain, stop } = previewVoice;
	previewVoice = null;
	const t = ctx.currentTime;
	gain.gain.cancelScheduledValues(t);
	gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
	gain.gain.exponentialRampToValueAtTime(0.0001, t + fade);
	stop(t + fade + 0.03);
}

function playPreview(midi: number): void {
	if (!previewOn) return;
	const c = ensureAudio();
	if (!c || !master) return;
	stopPreview(0.08);
	const t = c.currentTime;
	const gain = c.createGain();
	gain.connect(master);
	let stop: ((when: number) => void) | null = null;
	const layer = bank.layerForVelocity(0.4);
	if (source === "sample" && bank.ready) {
		const hit = bank.pick(midi, layer);
		// 0.16 的音量：听得见，但不打扰
		if (hit) stop = playSample(c, hit, gain, 0.4, t, 0.16);
	} else {
		stop = playSynth(c, midi, gain, t, 0.16);
	}
	if (!stop) return;
	previewVoice = { gain, stop };
	// 预听只响一小下
	window.setTimeout(() => stopPreview(), 1100);
}

/** 指针进入琴键：先按滑奏逻辑处理，再排一个预听 */
function enterKey(e: PointerEvent, midi: number): void {
	hoverPointer(e, midi);
	if (!previewOn || e.pointerType === "touch" || pointers.has(e.pointerId))
		return;
	previewMidi = midi;
	if (previewTimer) clearTimeout(previewTimer);
	previewTimer = setTimeout(() => {
		if (previewMidi === midi) playPreview(midi);
	}, 220);
}

/** 指针离开琴键：取消待触发的预听，并收掉正在响的那一个 */
function leaveKey(midi: number): void {
	if (previewTimer) {
		clearTimeout(previewTimer);
		previewTimer = null;
	}
	if (previewMidi === midi) previewMidi = null;
	stopPreview(0.1);
}

/* ============================================================
 * 彩蛋：连着弹出某首曲子的开头，就告诉你"你弹出了哪首"
 * ==========================================================*/
/** 曲库里每首的难度（按音符密度算三档星），只算一次 */
const songInfo = $derived.by(
	() =>
		new Map(
			PIANO_SONGS.map((song) => {
				const info = difficultyOf(parseMelody(song.melody), 60 / song.bpm);
				return [song.id, info] as const;
			}),
		),
);

const starText = (n: number): string =>
	"★".repeat(n) + "☆".repeat(Math.max(0, 3 - n));

/* ── 曲库：缩略轮廓、筛选与逐首最佳 ── */

/** 每首曲子的旋律轮廓（SVG polyline 的 points）：x = 时间、y = 音高倒置 */
const songRolls = $derived.by(
	() =>
		new Map(
			PIANO_SONGS.map((song) => {
				const events = parseMelody(song.melody).filter((e) => e.midi !== null);
				if (events.length < 2) return [song.id, ""] as const;
				const midis = events.map((e) => e.midi as number);
				const min = Math.min(...midis);
				const span = Math.max(1, Math.max(...midis) - min);
				const end = Math.max(
					0.001,
					events[events.length - 1].at + events[events.length - 1].dur,
				);
				const points = events
					.map((e) => {
						const x = (e.at / end) * 100;
						// 上下各留 12：轮廓不贴边，看着才像一条线而不是一堵墙
						const y = 88 - (((e.midi as number) - min) / span) * 76;
						return `${x.toFixed(1)},${y.toFixed(1)}`;
					})
					.join(" ");
				return [song.id, points] as const;
			}),
		),
);

/** 曲库搜索词与难度筛选 */
let songQuery = $state("");
let songFilter = $state<"all" | 1 | 2 | 3>("all");
/** 键盘选到第几首（↑↓ 移动、回车播放） */
let songCursor = $state(0);

const filteredSongs = $derived.by(() => {
	const q = songQuery.trim().toLowerCase();
	return PIANO_SONGS.filter((song) => {
		const info = songInfo.get(song.id);
		if (songFilter !== "all" && info?.stars !== songFilter) return false;
		if (q.length === 0) return true;
		return (
			song.title.toLowerCase().includes(q) ||
			song.artist.toLowerCase().includes(q) ||
			song.tags.some((tag) => tag.toLowerCase().includes(q))
		);
	});
});

/** 每首曲子在本模式 + 本判定窗口下的最佳成绩：直接印在卡片上 */
const songBests = $derived.by(() => {
	const mode = gameMode === "off" ? lastGameMode : gameMode;
	return new Map(
		PIANO_SONGS.map(
			(song) =>
				[song.id, loadBest(bestKey(song.id, mode, gameWindow))] as const,
		),
	);
});

/** 曲库的键盘操作：↑↓ 选、回车播放、Esc 关闭。返回 true = 这次按键被曲库用掉了 */
function songListKeyDown(e: KeyboardEvent): boolean {
	const list = filteredSongs;
	if (e.code === "ArrowDown" || e.code === "ArrowUp") {
		if (list.length === 0) return false;
		songCursor =
			(songCursor + (e.code === "ArrowDown" ? 1 : -1) + list.length) %
			list.length;
		const el = document.querySelector(`[data-song-index="${songCursor}"]`);
		if (el instanceof HTMLElement) el.scrollIntoView({ block: "nearest" });
		return true;
	}
	if (e.code === "Enter") {
		const song = list[songCursor];
		if (!song) return false;
		toggleSong(song);
		return true;
	}
	if (e.code === "Escape") {
		showLibrary = false;
		return true;
	}
	return false;
}

/** 曲库每首开头的 5 个音高（忽略节奏） */
const OPENINGS = PIANO_SONGS.map((song) => ({
	id: song.id,
	title: song.title,
	pitches: parseMelody(song.melody)
		.filter((e) => e.midi !== null)
		.slice(0, 5)
		.map((e) => e.midi as number),
})).filter((o) => o.pitches.length === 5);

function rememberNote(midi: number): void {
	recent = [...recent, midi].slice(-12);
	for (const opening of OPENINGS) {
		const n = opening.pitches.length;
		if (recent.length < n) return;
		const tail = recent.slice(-n);
		if (tail.every((m, i) => m === opening.pitches[i])) {
			cheer = { title: opening.title, songId: opening.id };
			if (cheerTimer) clearTimeout(cheerTimer);
			cheerTimer = setTimeout(() => {
				cheer = null;
			}, 4600);
			return;
		}
	}
}

/** 点彩蛋提示：打开曲库并把它放出来 */
function playCheered(): void {
	const song = PIANO_SONGS.find((s) => s.id === cheer?.songId);
	cheer = null;
	if (!song) return;
	showLibrary = true;
	toggleSong(song);
}

onMount(() => {
	void (async () => {
		// 清单只是一份小 JSON，先拿到就能知道样本总量并开始排队预热；
		// AudioContext 得等用户第一次交互才建（浏览器自动播放策略）
		bankReady = await bank.loadManifest();
		bankBroken = !bankReady;
		bankTotal = bank.totalCount;
		prewarmSamples();
	})();

	// 上次用的判定窗口与模式：紧接着开一局时不用重设
	const prefs = loadPrefs();
	if (prefs.window && prefs.window in WINDOW_PRESETS) {
		gameWindow = prefs.window as WindowPreset;
	}
	if (prefs.mode === "solo" || prefs.mode === "follow") {
		lastGameMode = prefs.mode;
	}
	if (prefs.theme === "neon" || prefs.theme === "gold") {
		stageTheme = prefs.theme;
	}
	if (typeof prefs.assist === "boolean") {
		assistMode = prefs.assist;
	}

	// 分享链接：/piano/#r=… → 载入对方的演奏（不自动播放，等用户点「回放」）
	if (location.hash.startsWith("#r=")) {
		const shared = decodeTake(location.hash);
		if (shared) {
			take = shared;
			tempo = shared.tempo;
			recStatus = "已载入分享的演奏，点「回放」试听";
			clearStatusLater();
		}
	}

	window.addEventListener("keydown", onKeyDown);
	window.addEventListener("keyup", onKeyUp);
	window.addEventListener("blur", releaseAllPointers);
	window.addEventListener("pointerup", releasePointerGlobal);
	window.addEventListener("pointercancel", releasePointerGlobal);
	return () => {
		window.removeEventListener("keydown", onKeyDown);
		window.removeEventListener("keyup", onKeyUp);
		window.removeEventListener("blur", releaseAllPointers);
		window.removeEventListener("pointerup", releasePointerGlobal);
		window.removeEventListener("pointercancel", releasePointerGlobal);
		stopPlayback();
		allNotesOff();
		if (bus) {
			// 外部总线的 AudioContext 归别人管（音乐播放器还挂在上面），
			// 只把自己这一段断开，绝不能 close。
			try {
				busOut?.disconnect();
			} catch {
				/* 已断开 */
			}
		} else {
			ctx?.close();
		}
		ctx = null;
		busOut = null;
		bank.dispose();
	};
});

/** 音源状态：顶栏与设置面板共用一句话 */
const sourceLabel = $derived.by(() => {
	if (source === "synth") return "合成器";
	if (bankBroken) return "采样不可用";
	if (bankTotal > 0 && bankLoaded >= bankTotal) return "采样已就绪";
	return `采样 ${bankLoaded}/${bankTotal}`;
});

/** 力度对应的层名，用于提示当前用的是哪一层 */
const LAYER_HINT: Record<PianoLayer, string> = {
	pp: "很轻",
	mp: "轻",
	mf: "中强",
	ff: "强",
};

const WAVES: { id: typeof wave; name: string }[] = [
	{ id: "triangle", name: "三角" },
	{ id: "sine", name: "正弦" },
	{ id: "sawtooth", name: "锯齿" },
	{ id: "square", name: "方波" },
];

/** 88 键概览条：A0(21) 到 C8(108)，共 52 个白键 */
const OVERVIEW_START = 21;
const OVERVIEW_WHITE = 52;
const OVERVIEW_KEYS = Array.from({ length: OVERVIEW_WHITE }, (_, i) => i);
const LAYER_LIST = Array.from({ length: LAYERS }, (_, i) => i);

/** 某个音在 88 键概览上的横向位置（百分比）；超出 88 键返回 -1 */
function overviewX(midi: number): number {
	if (midi < OVERVIEW_START || midi > 108) return -1;
	let n = 0;
	for (let m = OVERVIEW_START; m < midi; m++) {
		if (WHITE_SEMITONES.includes(((m % 12) + 12) % 12)) n += 1;
	}
	return (n / OVERVIEW_WHITE) * 100;
}

const overviewWindow = $derived.by(() => {
	const left = overviewX(baseMidi);
	const right = overviewX(baseMidi + span);
	if (left < 0 || right < 0) return { left: 0, width: 100 };
	return { left, width: Math.max(2, right - left) };
});

/** 概览条上的 C 刻度：只标 88 键里真实存在的那些 C */
const OVERVIEW_TICKS = [12, 24, 36, 48, 60, 72, 84, 96, 108].filter(
	(m) => overviewX(m) >= 0,
);

/** 当前曲子用到的音域：一眼看出这首占多宽（窄屏视野不够时的提示） */
const songRange = $derived.by(() => {
	const t = track;
	if (!t) return null;
	let min = 127;
	let max = 0;
	for (const e of t.events) {
		if (e.midi === null) continue;
		if (e.midi < min) min = e.midi;
		if (e.midi > max) max = e.midi;
	}
	if (min > max) return null;
	const left = overviewX(min);
	const right = overviewX(max + 1);
	if (left < 0) return null;
	return { left, width: Math.max(1.5, (right < 0 ? 100 : right) - left) };
});

/** 概览条上的横向百分比 → 那一格的白键音 */
function overviewMidiAt(percent: number): number | null {
	const target = (percent / 100) * OVERVIEW_WHITE;
	let n = 0;
	for (let m = OVERVIEW_START; m <= 108; m += 1) {
		if (!WHITE_SEMITONES.includes(((m % 12) + 12) % 12)) continue;
		if (n >= target) return m;
		n += 1;
	}
	return null;
}

/** 点概览条：把视野整八度挪到点到的那一段 */
function jumpToOverview(event: MouseEvent): void {
	const el = event.currentTarget as HTMLElement | null;
	if (!el) return;
	const rect = el.getBoundingClientRect();
	if (rect.width <= 0) return;
	const percent = ((event.clientX - rect.left) / rect.width) * 100;
	const midi = overviewMidiAt(percent);
	if (midi === null) return;
	allNotesOff();
	baseMidi = Math.min(
		MAX_BASE,
		Math.max(MIN_BASE, Math.floor((midi - span / 2) / 12) * 12),
	);
	prewarmSamples();
}
</script>

<div
	class="piano"
	class:theme-neon={stageTheme === "neon"}
	class:piano--compact={compact}
	class:is-judging={judging}
>
	<!-- 顶部：标题 + 状态 + 操作 -->
	<header class="piano__bar">
		<div class="piano__brand">
			<h1>键盘钢琴</h1>
			<p>
				电脑键盘直接弹 · {span === MINI_SPAN ? "两个" : "四个"}八度 · 24 复音 · 曲库 {PIANO_SONGS.length}
				首 · 施坦威采样
			</p>
		</div>

		<div class="piano__meters">
			<span class="piano__meter"><i>音域</i><b>{octaveLabel}</b></span>
			<span class="piano__meter"><i>音源</i><b>{sourceLabel}</b></span>
			<span class="piano__meter"><i>复音</i><b>{active.length} / {MAX_VOICES}</b></span>
			<span class="piano__meter"><i>键位</i><b>{currentScheme.name}</b></span>
			<span class="piano__meter"><i>层</i><b>{layerLabel}</b></span>
		</div>

		<div class="piano__actions">
			<!-- 演出控制：延音留文字（一眼看懂），舞台与录音用图标 -->
			<div class="piano__group">
				<button
					type="button"
					class="piano__btn"
					class:is-on={sustain}
					onclick={() => setSustain(!sustain)}
					title="延音：空格键也可以切换"
				>
					延音
				</button>
				<button
					type="button"
					class="piano__icon-btn"
					onclick={() => setTheme(stageTheme === "gold" ? "neon" : "gold")}
					title={`界面配色：${stageTheme === "gold" ? "暖金" : "霓虹"}（点一下换，会记住）`}
					aria-label="切换舞台配色"
				>
					<Icon icon="material-symbols:palette" style="font-size: 18px" />
				</button>
				<button
					type="button"
					class="piano__icon-btn piano__icon-btn--rec"
					class:is-on={recording}
					onclick={toggleRecord}
					title={recording ? "停止录音" : "录音"}
					aria-label={recording ? "停止录音" : "录音"}
					aria-pressed={recording}
				>
					<Icon icon="material-symbols:fiber-manual-record" style="font-size: 18px" />
				</button>
			</div>

			<!-- 入口：曲库与设置是次级，节奏游戏是主行动，可视化是外链 -->
			<div class="piano__group">
				<button
					type="button"
					class="piano__btn"
					class:is-on={showLibrary}
					onclick={() => (showLibrary = !showLibrary)}
				>
					<Icon icon="material-symbols:library-music" style="font-size: 16px" />
					曲库
					<i class="piano__btn-count">{PIANO_SONGS.length}</i>
				</button>
				<button
					type="button"
					class="piano__btn"
					class:is-on={showSettings}
					onclick={() => (showSettings = !showSettings)}
				>
					<Icon icon="material-symbols:settings" style="font-size: 16px" />
					设置
				</button>
				<button
					type="button"
					class="piano__btn piano__btn--gold"
					class:is-on={judging}
					title="选一首曲子后一键开局（用上次的模式）"
					onclick={quickGame}
				>
					<Icon icon="material-symbols:piano" style="font-size: 17px" />
					节奏游戏
				</button>
				<a
					class="piano__btn piano__btn--ghost"
					href="/music/"
					title="去音乐可视化页：现场弹奏会驱动那片 3D 地形"
				>
					音乐可视化 →
				</a>
			</div>
		</div>
	</header>

	<!-- 录音条：只在录着、有录音或需要提示时出现，免得平时白占一行 -->
	{#if recording || take || recStatus}
		<div class="piano__rec">
			{#if recording}
				<span class="piano__rec-live">● 录着 {recSeconds.toFixed(1)}s · {recCount} 个音</span>
			{:else if take}
				<span class="piano__rec-info">{takeLabel}</span>
				<button type="button" class="piano__btn" onclick={playTake}>回放</button>
				<button type="button" class="piano__btn" onclick={exportTake}>导出 WAV</button>
				<button type="button" class="piano__btn" onclick={shareTake}>分享链接</button>
			{/if}
			{#if recStatus}
				<span class="piano__rec-status">{recStatus}</span>
			{/if}
		</div>
	{/if}

	<!-- 设置面板 -->
	{#if showSettings}
		<button
			type="button"
			class="piano__scrim"
			aria-label="关闭设置"
			onclick={() => (showSettings = false)}
		></button>
		<section class="piano__settings">
			<span class="piano__settings-cap">演奏设置</span>
			<div class="piano__field">
				<span class="piano__label">音源</span>
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={source === "sample"}
						onclick={() => setSource("sample")}
					>
						采样 · 施坦威
					</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={source === "synth"}
						onclick={() => setSource("synth")}
					>
						合成器
					</button>
				</div>
				<p class="piano__hint">
					{#if bankBroken}
						样本清单没拿到，已退回合成音源。
					{:else}
						施坦威采样（AKAI 录制 · 公有领域 · sfzinstruments 整理），4 个力度层随弹随载：{bankLoaded}
						/ {bankTotal} 已就绪；样本没到位时先用合成音顶上，不会没声音。
					{/if}
				</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">键位方案</span>
				<div class="piano__chips">
					{#each SCHEMES as s (s.id)}
						<button
							type="button"
							class="piano__chip"
							class:is-on={schemeId === s.id}
							onclick={() => setScheme(s.id)}
						>
							{s.name}
						</button>
					{/each}
				</div>
				<p class="piano__hint">{currentScheme.desc}</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">视野</span>
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={span === MINI_SPAN}
						onclick={() => setSpan(MINI_SPAN)}
					>
						两个八度
					</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={span === FULL_SPAN}
						onclick={() => setSpan(FULL_SPAN)}
					>
						四个八度
					</button>
				</div>
				<p class="piano__hint">窄屏默认两个八度，每个键更宽更好按；换层 [ ] 与移调 ↑ ↓ 不受影响</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">音色</span>
				<div class="piano__chips">
					{#each WAVES as w (w.id)}
						<button
							type="button"
							class="piano__chip"
							class:is-on={wave === w.id}
							onclick={() => setWave(w.id)}
						>
							{w.name}
						</button>
					{/each}
				</div>
				<p class="piano__hint">两个振荡器叠加，一个微失谐，再经过低通滤波（仅合成音源下生效）</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">键位层</span>
				<div class="piano__chips">
					{#each LAYER_LIST as i (i)}
						<button
							type="button"
							class="piano__chip"
							class:is-on={layer === i}
							onclick={() => {
								allNotesOff();
								layer = i;
							}}
						>
							第 {i + 1} 层 · {noteName(baseMidi + i * LAYER_SPAN)} 起
						</button>
					{/each}
				</div>
				<p class="piano__hint">快捷键 [ 与 ] 换层，每层覆盖两个八度</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">整体移调</span>
				<div class="piano__chips">
					<button type="button" class="piano__chip" onclick={() => shiftOctave(-1)}>− 降八度</button>
					<b class="piano__value">{octaveLabel}</b>
					<button type="button" class="piano__chip" onclick={() => shiftOctave(1)}>升八度 +</button>
				</div>
				<p class="piano__hint">快捷键 ↑ ↓，四个八度可整体移调</p>
			</div>

			<span class="piano__settings-cap">音量与空间</span>
			<div class="piano__field">
				<span class="piano__label">音量</span>
				<div class="piano__chips">
					<input
						class="piano__range"
						type="range"
						min="0"
						max="1"
						step="0.01"
						value={volume}
						oninput={(e) => setVolume(Number(e.currentTarget.value))}
					/>
					<b class="piano__value">{Math.round(volume * 100)}%</b>
				</div>
			</div>

			<div class="piano__field">
				<span class="piano__label">力度</span>
				<div class="piano__chips">
					<input
						class="piano__range"
						type="range"
						min="0.15"
						max="1"
						step="0.01"
						value={touch}
						oninput={(e) => setTouch(Number(e.currentTarget.value))}
					/>
					<b class="piano__value">
						{Math.round(touch * 100)}% · {LAYER_HINT[bank.layerForVelocity(touch)]}
					</b>
				</div>
				<p class="piano__hint">
					采样音源按力度选层（很轻 / 轻 / 中强 / 强）；鼠标点琴键时按点击位置决定力度，越靠下越响
				</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">混响</span>
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={reverbOn}
						onclick={() => setReverb(!reverbOn)}
					>
						{reverbOn ? "已开启" : "已关闭"}
					</button>
				</div>
				<p class="piano__hint">脉冲响应由衰减噪声现场生成</p>
			</div>

			<span class="piano__settings-cap">教学辅助</span>
			<div class="piano__field">
				<span class="piano__label">悬停预听</span>
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={previewOn}
						onclick={() => (previewOn = !previewOn)}
					>
						{previewOn ? "已开启" : "已关闭"}
					</button>
				</div>
				<p class="piano__hint">鼠标停在琴键上 220 毫秒，用很轻的音试听一下；触屏没有悬停，不适用</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">乐理提示</span>
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={chordOn}
						onclick={() => (chordOn = !chordOn)}
					>
						和弦显示
					</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={scaleOn}
						onclick={() => (scaleOn = !scaleOn)}
					>
						音阶指南
					</button>
				</div>
				{#if scaleOn}
					<div class="piano__chips">
						{#each SCALES as s (s.id)}
							<button
								type="button"
								class="piano__chip"
								class:is-on={scaleId === s.id}
								onclick={() => (scaleId = s.id)}
							>
								{s.name}
							</button>
						{/each}
					</div>
				{/if}
				<p class="piano__hint">
					按下三个音以上时在音名条右侧显示和弦名；音阶指南会把调外音压暗，随手按也不难听
				</p>
			</div>

			<span class="piano__settings-cap">练习与游戏</span>
			<div class="piano__field">
				<span class="piano__label">练习</span>
				<div class="piano__chips">
					<button type="button" class="piano__chip" onclick={setLoopA}>设 A 点</button>
					<button type="button" class="piano__chip" onclick={setLoopB}>设 B 点</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={looping}
						onclick={() => (looping = !looping)}
						disabled={loopB <= loopA}
					>
						A/B 循环
					</button>
					<button type="button" class="piano__chip" onclick={clearLoop}>清除</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={hintsOn}
						onclick={() => (hintsOn = !hintsOn)}
					>
						下一音提示
					</button>
				</div>
				<p class="piano__hint">
					{loopB > loopA
						? `循环区间：${loopA.toFixed(1)} → ${loopB.toFixed(1)} 拍`
						: "播放或暂停时点「设 A 点 / 设 B 点」框出一段反复练，降速不会变调"}
				</p>
			</div>

			<div class="piano__field">
				<span class="piano__label">节奏游戏</span>
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={gameMode === "off"}
						onclick={() => startGame("off")}
					>
						关闭
					</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={gameMode === "follow"}
						onclick={() => startGame("follow")}
					>
						跟弹
					</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={gameMode === "solo"}
						onclick={() => startGame("solo")}
					>
						独奏
					</button>
				</div>
				<!-- 判定：默认按音高，宽松档只判时机（开荒新曲子用） -->
				<div class="piano__chips">
					<button
						type="button"
						class="piano__chip"
						class:is-on={!assistMode}
						title="按下的音必须和谱面一致，按错记错音"
						onclick={() => setAssist(false)}
					>
						按音高
					</button>
					<button
						type="button"
						class="piano__chip"
						class:is-on={assistMode}
						title="只看时机不看音高：按对拍子就算命中，用来开荒"
						onclick={() => setAssist(true)}
					>
						只判时机
					</button>
				</div>
				<div class="piano__chips">
					{#each WINDOW_ORDER as preset (preset)}
						<button
							type="button"
							class="piano__chip"
							class:is-on={gameWindow === preset}
							onclick={() => {
								gameWindow = preset;
								savePrefs({ window: preset });
								refreshBest();
							}}
						>
							{WINDOW_LABEL[preset]} ±{WINDOW_PRESETS[preset].perfect}s
						</button>
					{/each}
				</div>
				<p class="piano__hint">
					跟弹：曲子不发声，你弹的每个音按时间差判定，漏掉或按错会断连击；独奏连下一音提示也关掉。
					开局 3 秒倒计时（点一下可取消），跑完出结算，成绩按「曲子 + 模式 + 窗口」分别记最佳。
				</p>
			</div>
		</section>
	{/if}

	<!-- 曲库：公共版权与民歌旋律，单声部简化改编 -->
	{#if showLibrary}
		<section class="piano__library">
			<div class="piano__library-head">
				<span class="piano__label">
					曲库 · {filteredSongs.length}<i>/{PIANO_SONGS.length}</i>
				</span>
				<div class="piano__library-tools">
					<input
						class="piano__search"
						type="search"
						placeholder="搜曲子 / 作者 / 标签"
						aria-label="搜索曲子"
						bind:value={songQuery}
					/>
					<div class="piano__chips">
						<button
							type="button"
							class="piano__chip"
							class:is-on={songFilter === "all"}
							onclick={() => (songFilter = "all")}
						>
							全部
						</button>
						{#each [1, 2, 3] as level (level)}
							<button
								type="button"
								class="piano__chip"
								class:is-on={songFilter === level}
								title={`只看难度 ${level} 星`}
								onclick={() => (songFilter = level)}
							>
								{starText(level)}
							</button>
						{/each}
					</div>
				</div>
			</div>
			<ul class="piano__songs">
				{#each filteredSongs as song, i (song.id)}
					{@const info = songInfo.get(song.id)}
					{@const bestScore = songBests.get(song.id) ?? null}
					<li>
						<button
							type="button"
							class="piano__song"
							class:is-on={currentSongId === song.id}
							class:is-playing={currentSongId === song.id && isPlaying}
							class:is-cursor={i === songCursor}
							data-song-index={i}
							title={song.note ?? ""}
							onclick={() => toggleSong(song)}
						>
							<!-- 旋律轮廓：一眼看出这首是高亢、下行还是平缓 -->
							<span class="piano__song-roll" aria-hidden="true">
								<svg viewBox="0 0 100 100" preserveAspectRatio="none">
									<polyline points={songRolls.get(song.id) ?? ""} />
								</svg>
							</span>
							<span class="piano__song-body">
								<span class="piano__song-title">
									{song.title}
									{#if song.partial}<i class="piano__tag">片段</i>{/if}
								</span>
								<span class="piano__song-meta">
									{song.artist} · {song.bpm} BPM · {info?.density.toFixed(1)} 音/秒
								</span>
								<span class="piano__song-foot">
									<span
										class="piano__song-diff"
										title={`难度 ${starText(info?.stars ?? 1)}：每秒约 ${info?.density.toFixed(1)} 个音`}
									>
										{#each [1, 2, 3] as level (level)}
											<i class:is-on={level <= (info?.stars ?? 1)}></i>
										{/each}
									</span>
									{#if bestScore}
										<span class="piano__song-best" title="当前模式与判定窗口下的最佳成绩">
											最佳 {bestScore.score} · {bestScore.rank}
										</span>
									{/if}
									<span class="piano__song-tags">
										{#each song.tags as t (t)}<i class="piano__tag">{t}</i>{/each}
									</span>
								</span>
							</span>
						</button>
					</li>
				{/each}
				{#if filteredSongs.length === 0}
					<li class="piano__songs-empty">没有匹配的曲子：换个词，或者点「全部」</li>
				{/if}
			</ul>
			<p class="piano__hint">
				↑ ↓ 选曲 · 回车播放 · Esc 关闭；播放中依然可以自己弹，两者会叠在一起
			</p>
		</section>
	{/if}

	<!-- 播放条：曲子和自己的录音共用同一条轨道 -->
	{#if track}
		<div class="piano__player">
			<div class="piano__player-info">
				<b>{track.title}</b>
				<span>{track.artist}</span>
			</div>
			<div class="piano__player-ctrl">
				<button
					type="button"
					class="piano__btn piano__btn--gold"
					onclick={() => (isPlaying ? pausePlayback() : resumeTrack())}
				>
					{isPlaying ? "暂停" : "继续"}
				</button>
				<button type="button" class="piano__btn" onclick={() => stopPlayback()}>停止</button>
			</div>
			{#if looping && loopB > loopA}
				<span class="piano__loop-tag">循环 {loopA.toFixed(1)} – {loopB.toFixed(1)} 拍</span>
			{/if}
			{#if hintVisible && hintMidi !== null}
				<span class="piano__next">
					下一个音 <b>{noteName(hintMidi)}</b>
					{#if labelFor(hintMidi)}<i>键 {labelFor(hintMidi)}</i>{/if}
				</span>
			{/if}
			<label class="piano__player-tempo">
				<span>速度</span>
				<input
					class="piano__range"
					type="range"
					min="50"
					max="180"
					step="1"
					value={tempo}
					oninput={(e) => (tempo = Number(e.currentTarget.value))}
				/>
				<b>{tempo}</b>
			</label>
			<div class="piano__player-bar">
				<i style={`width:${progress * 100}%`}></i>
			</div>
		</div>
	{/if}

	<!-- 游戏条：对局中的实时数据。结算不再挤在这里，改成居中的浮层 -->
	{#if judging}
		<div class="piano__hud">
			<span class="piano__hud-item">
				<i>分数</i>
				<b>{judge.score}</b>
			</span>
			<span class="piano__hud-item">
				<i>准确率</i>
				<b>{Math.round(accNow * 100)}%</b>
			</span>
			<span class="piano__hud-detail">
				完美 {judge.counts.perfect} · 好 {judge.counts.good} · 差 {judge.counts.ok} · 错音 {judge
					.counts.wrong} · 漏 {judge.counts.miss}{judge.counts.broken > 0
					? ` · 断 ${judge.counts.broken}`
					: ""}
			</span>
			<span class="piano__hud-mode">
				{gameMode === "solo" ? "独奏" : "跟弹"} · {WINDOW_LABEL[gameWindow]}窗口{assistMode
					? " · 只判时机"
					: ""}
			</span>
			{#if best}
				<span class="piano__hud-best">最佳 {best.score}（{best.rank}）</span>
			{/if}
			<div class="piano__hud-actions">
				<button type="button" class="piano__btn" onclick={() => startGame(gameMode)}>重来</button>
				<button type="button" class="piano__btn" onclick={exitGame}>退出游戏</button>
			</div>
		</div>
	{/if}

	<!-- 当前发声的音：键位 + 音名 -->
	<div class="piano__readout" aria-live="polite">
		{#if active.length === 0}
			<span class="piano__idle">按下琴键，或用电脑键盘弹</span>
		{:else}
			{#each active as a (a.midi)}
				<span class="piano__note">
					<b>{noteName(a.midi)}</b>
					<i>{a.label}</i>
				</span>
			{/each}
		{/if}
		{#if chord}
			<span class="piano__chord">{chord.label}</span>
		{/if}
		{#if sustain}
			<span class="piano__sustain">SUSTAIN</span>
		{/if}
	</div>

	<!-- 彩蛋：连着弹出某首曲子的开头时提示一下 -->
	{#if cheer}
		<button type="button" class="piano__cheer" onclick={playCheered}>
			<span>你弹出了《{cheer.title}》</span>
			<i>点这里听整首</i>
		</button>
	{/if}

	<!-- 88 键概览条：C 刻度 + 当前曲子的音域 + 可视窗口 + 正在响的音（点一下把视野挪过去） -->
	<button
		type="button"
		class="piano__overview"
		onclick={jumpToOverview}
		title="点一下把视野挪到那一段（A0 – C8）"
		aria-label="88 键音域导航"
	>
		<span class="piano__overview-keys">
			{#each OVERVIEW_KEYS as k (k)}<i></i>{/each}
		</span>
		{#if songRange}
			<span
				class="piano__overview-song"
				style={`left:${songRange.left}%;width:${songRange.width}%`}
			></span>
		{/if}
		{#each OVERVIEW_TICKS as m (m)}
			<span class="piano__overview-tick" style={`left:${overviewX(m)}%`}>
				{noteName(m)}
			</span>
		{/each}
		<span
			class="piano__overview-window"
			style={`left:${overviewWindow.left}%;width:${overviewWindow.width}%`}
		></span>
		{#each active as a (a.midi)}
			{#if overviewX(a.midi) >= 0}
				<span class="piano__overview-dot" style={`left:${overviewX(a.midi)}%`}></span>
			{/if}
		{/each}
	</button>

	<!-- 3D 舞台：键盘带透视倾角，音符从对应琴键上方弹出 -->
	<div class="piano__stage" class:is-sustain={sustain}>
		<!-- 开局准备：三秒里先说清"这首曲子要按哪些键"，点一下取消 -->
		{#if countdown > 0 && readyInfo}
			<button
				type="button"
				class="piano__ready"
				title="点一下取消这一局"
				onclick={exitGame}
			>
				<span class="piano__ready-count">{countdown}</span>
				<span class="piano__ready-body">
					<b class="piano__ready-title">{readyInfo.title}</b>
					<span class="piano__ready-meta">{readyInfo.meta}</span>
					<span class="piano__ready-keys">
						<i>{readyInfo.range}</i>
						<b>{readyInfo.keys}</b>
					</span>
					<span class="piano__ready-tip">点这里取消</span>
				</span>
			</button>
		{/if}
		<!-- 判定提示：叠着显示，快速连打时才看得清 -->
		{#if flashes.length > 0}
			<div class="piano__judges">
				{#each flashes as f (f.id)}
					<span
						class="piano__judge"
						class:is-perfect={f.grade === "perfect"}
						class:is-good={f.grade === "good"}
						class:is-ok={f.grade === "ok"}
						class:is-wrong={f.grade === "wrong"}
						class:is-miss={f.grade === "miss"}
						class:is-broken={f.grade === "broken"}
					>
						{f.text}
					</span>
				{/each}
			</div>
		{/if}
		<!-- 连击：数字当主角，每涨一次弹一下（{#key} 让它重建，动画才会重播） -->
		{#if judging && !showResult && judge.combo >= 3}
			{#key judge.combo}
				<span
					class="piano__combo"
					class:is-hot={judge.combo >= 10}
					class:is-fire={judge.combo >= 25}
				>
					<b>{judge.combo}</b>
					<i>连击</i>
				</span>
			{/key}
		{/if}
		<!-- 连击里程碑 -->
		{#if comboMilestone}
			<span class="piano__milestone">{comboMilestone.value} 连击</span>
		{/if}
		<div class="piano__scroll">
		<!-- 舞台：琴键上方的空间，落下的音符条 / 命中星芒 / 光带都在这一层 -->
		<div class="piano__rain-area" aria-hidden="true">
			<!-- 跑道刻度：细线是拍、亮线是每 4 拍的小节线。
			     落速固定 → 它们是等距的，整层按拍平移（每拍重新对齐一次，不靠每帧去挪）。 -->
			{#key beatIndex}
				<div
					class="piano__runway"
					class:is-on={isPlaying}
					style={`--beat-ms:${beatMs}ms;--beat-h:${beatPx}px;--bar-delay:${barDelayMs}ms`}
				>
					<i class="piano__runway-grid"></i>
					<i class="piano__runway-bars"></i>
				</div>
			{/key}
			<div class="piano__beam" class:is-on={isPlaying} style={`--power:${power}`}></div>
			<!-- 判定线上的一闪：命中留金痕、错音红痕、漏音灰痕 -->
			<div class="piano__traces">
				{#each traces as t (t.id)}
					<span
						class="piano__trace"
						class:is-perfect={t.grade === "perfect"}
						class:is-good={t.grade === "good"}
						class:is-ok={t.grade === "ok"}
						class:is-wrong={t.grade === "wrong"}
						class:is-miss={t.grade === "miss"}
						style={`left:${t.x}%`}
					></span>
				{/each}
			</div>
			<div class="piano__rain">
				{#each rain as r (r.id)}
					<span
						class="piano__rain-bar"
						class:is-blank={!r.label}
						style={`left:${r.x}%;height:${r.height}px;--fall:${r.dur}ms`}
					>
						{#if r.label}
							<!-- 键位提示的主体：条上直接写着该按哪颗键 -->
							<b class="piano__rain-key">{r.label}</b>
						{/if}
					</span>
				{/each}
			</div>
			<div class="piano__sparks">
				{#each sparks as s (s.id)}
					<i
						class="piano__spark"
						style={`left:${s.x}%;--tx:${s.tx}px;--ty:${s.ty}px;--size:${s.size}px;animation-delay:${s.delay}ms`}
					></i>
				{/each}
			</div>
		</div>
		<div class="piano__keys" style={`--white-count:${whiteKeys.length}`}>
		{#each whiteKeys as k, i (k.midi)}
			<button
				type="button"
				class="piano__key piano__key--white"
				class:is-down={sounding.has(k.midi)}
				class:is-out={scaleOn && !scalePcs.has(((k.midi % 12) + 12) % 12)}
				class:is-hint={hintVisible && hintMidi === k.midi}
				class:is-miss={missKey === k.midi}
				class:is-locked={!labelFor(k.midi)}
				class:is-coming={comingKeys.has(k.midi)}
				class:is-holding={holdingKeys.includes(k.midi)}
				title={labelFor(k.midi) ? undefined : "这一层弹不到，按 [ 或 ] 换层"}
				style={`--vel:${sounding.get(k.midi)?.velocity ?? 0};--i:${i}`}
				onpointerdown={(e) => pressPointer(e, k.midi)}
				onpointerenter={(e) => enterKey(e, k.midi)}
				onpointerleave={() => leaveKey(k.midi)}
				onpointerup={(e) => releasePointer(e, k.midi)}
				onpointercancel={(e) => releasePointer(e, k.midi)}
				aria-label={noteName(k.midi)}
			>
				{#if isC(k.midi)}<span class="piano__key-note">{noteName(k.midi)}</span>{/if}
				<span class="piano__key-label">{labelFor(k.midi)}</span>
			</button>
		{/each}
		{#each blackKeys as k, i (k.midi)}
			<button
				type="button"
				class="piano__key piano__key--black"
				class:is-down={sounding.has(k.midi)}
				class:is-out={scaleOn && !scalePcs.has(((k.midi % 12) + 12) % 12)}
				class:is-hint={hintVisible && hintMidi === k.midi}
				class:is-miss={missKey === k.midi}
				class:is-locked={!labelFor(k.midi)}
				class:is-coming={comingKeys.has(k.midi)}
				class:is-holding={holdingKeys.includes(k.midi)}
				title={labelFor(k.midi) ? undefined : "这一层弹不到，按 [ 或 ] 换层"}
				style={`left:${k.left}%;--vel:${sounding.get(k.midi)?.velocity ?? 0};--i:${i}`}
				onpointerdown={(e) => pressPointer(e, k.midi)}
				onpointerenter={(e) => enterKey(e, k.midi)}
				onpointerleave={() => leaveKey(k.midi)}
				onpointerup={(e) => releasePointer(e, k.midi)}
				onpointercancel={(e) => releasePointer(e, k.midi)}
				aria-label={noteName(k.midi)}
			>
				<span class="piano__key-label">{labelFor(k.midi)}</span>
			</button>
		{/each}
		</div>
		</div>

		<!-- 飞出的音符 -->
		<div class="piano__fly-layer" aria-hidden="true">
			{#each flying as f (f.id)}
				<span class="piano__fly" style={`left:${f.x}%`}>
					<b>{f.name}</b>
					<i>{f.label}</i>
				</span>
			{/each}
		</div>
	</div>

	<!-- 键位映射图例 -->
	<footer class="piano__legend">
		<span class="piano__legend-title">键位映射</span>
		<div class="piano__legend-list">
			{#each legend as item (item.offset)}
				<span class="piano__legend-item" class:is-black={!WHITE_SEMITONES.includes(item.offset % 12)}>
					<b>{item.labels.join(" / ")}</b>
					{item.name}
				</span>
			{/each}
		</div>
		<span class="piano__credit">
			采样钢琴音色：
			<a
				href="https://github.com/sfzinstruments/SplendidGrandPiano"
				target="_blank"
				rel="noreferrer">SplendidGrandPiano</a
			>
			（AKAI 于 2000 年以公有领域释出，sfzinstruments 整理）；合成音色、混响与舞台视觉为本站自研
		</span>
	</footer>

	<!-- 结算：居中浮层。评级先揭示、分数滚动，再给分项与最佳对比 -->
	{#if showResult && result}
		<div class="piano__result" role="dialog" aria-label="本局结算">
			<button
				type="button"
				class="piano__result-scrim"
				aria-label="关闭结算"
				onclick={exitGame}
			></button>
			<div class="piano__result-panel">
				<span
					class="piano__result-rank"
					class:is-s={result.rank === "S"}
					class:is-a={result.rank === "A"}
				>
					{result.rank}
				</span>
				<span class="piano__result-title">{track?.title ?? "这一局"}</span>
				<span class="piano__result-meta">
					{gameMode === "solo" ? "独奏" : "跟弹"} · {WINDOW_LABEL[gameWindow]}窗口
					{#if newRecord}<em class="piano__record">新纪录</em>{/if}
				</span>
				<div class="piano__result-score"><b>{scoreShown}</b><i>分</i></div>
				<div class="piano__result-facts">
					<span><i>准确率</i><b>{Math.round(result.acc * 100)}%</b></span>
					<span><i>最高连击</i><b>{result.maxCombo}</b></span>
					<span><i>最佳</i><b>{best ? `${best.score}（${best.rank}）` : "—"}</b></span>
				</div>
				<ul class="piano__result-bars">
					{#each RESULT_ROWS as row (row.grade)}
						<li class:is-zero={result.counts[row.grade] === 0}>
							<i>{row.label}</i>
							<span class="piano__result-track">
								<b
									style={`width:${resultBarWidth(result.counts[row.grade])}%;background:${GRADE_COLOR[row.grade]}`}
								></b>
							</span>
							<em>{result.counts[row.grade]}</em>
						</li>
					{/each}
				</ul>
				<div class="piano__result-actions">
					<button
						type="button"
						class="piano__btn piano__btn--gold"
						onclick={() => startGame(gameMode)}
					>
						再来一次
					</button>
					<button type="button" class="piano__btn" onclick={listenAgain}>听一遍</button>
					<button type="button" class="piano__btn" onclick={exitGame}>退出</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.piano {
		display: flex;
		flex-direction: column;
		gap: 14px;
		width: 100%;
		max-width: 1180px;
		margin: 0 auto;
		color: rgba(255, 255, 255, 0.92);
	}

	/* ── 顶栏 ── */
	.piano__bar {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
	}

	.piano__brand h1 {
		margin: 0;
		font-size: 22px;
		font-weight: 700;
		letter-spacing: 0.04em;
	}

	.piano__brand p {
		margin: 4px 0 0;
		font-size: 12px;
		color: rgba(255, 255, 255, 0.5);
	}

	.piano__meters {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.piano__meter {
		display: inline-flex;
		gap: 6px;
		align-items: baseline;
		padding: 5px 10px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.05);
		font-size: 11px;
	}

	.piano__meter i {
		font-style: normal;
		color: rgba(255, 255, 255, 0.45);
	}

	.piano__meter b {
		font-weight: 600;
		color: rgb(var(--piano-text-rgb) / 0.95);
	}

	.piano__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		align-items: center;
	}

	/* 分两组：左边是演出控制，右边是入口，中间一条细分隔线 */
	.piano__group {
		display: inline-flex;
		gap: 6px;
		align-items: center;
	}

	.piano__group + .piano__group {
		padding-left: 14px;
		border-left: 1px solid rgba(255, 255, 255, 0.1);
	}

	.piano__icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 10px;
		background: rgba(255, 255, 255, 0.05);
		color: rgba(255, 255, 255, 0.66);
		cursor: pointer;
		transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
	}

	.piano__icon-btn:hover {
		background: rgb(var(--piano-rgb) / 0.18);
		color: #fff;
	}

	.piano__icon-btn.is-on {
		border-color: var(--piano-accent);
		background: var(--piano-accent-soft);
		color: #fff;
	}

	.piano__icon-btn--rec.is-on {
		border-color: rgba(255, 96, 80, 0.85);
		background: rgba(255, 96, 80, 0.22);
		color: #fff;
		animation: rec-pulse 1.2s ease-in-out infinite;
	}

	.piano__btn {
		display: inline-flex;
		gap: 6px;
		align-items: center;
		padding: 8px 14px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.06);
		color: rgba(255, 255, 255, 0.82);
		font-size: 12px;
		cursor: pointer;
		transition: background-color 0.2s ease, color 0.2s ease, transform 0.2s ease;
	}

	/* 曲库后面的数字：小药丸，不跟标题抢重量 */
	.piano__btn-count {
		padding: 0 6px;
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.12);
		font-style: normal;
		font-size: 10px;
		line-height: 16px;
	}

	.piano__btn:hover {
		background: rgb(var(--piano-rgb) / 0.2);
		color: #fff;
		transform: translateY(-1px);
	}

	.piano__btn.is-on {
		border-color: rgb(var(--piano-rgb) / 0.7);
		background: rgb(var(--piano-rgb) / 0.24);
		color: #fff;
	}

	.piano__btn--ghost {
		text-decoration: none;
	}

	/* ── 设置面板 ── */
	.piano__settings {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 14px;
		padding: 16px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 16px;
		background: rgba(255, 255, 255, 0.04);
	}

	/* 分节标题：占满整行，把十几个字段切成四段，扫读时有落脚点 */
	.piano__settings-cap {
		grid-column: 1 / -1;
		display: flex;
		gap: 10px;
		align-items: center;
		padding-top: 12px;
		border-top: 1px solid rgba(255, 255, 255, 0.08);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.12em;
		color: rgb(var(--piano-text-rgb) / 0.85);
	}

	.piano__settings-cap:first-child {
		padding-top: 0;
		border-top: 0;
	}

	/* 字段说明平时收起来：十几条说明同时铺开就是一面灰墙，指到哪条看哪条 */
	.piano__settings .piano__hint {
		max-height: 0;
		margin: 0;
		overflow: hidden;
		opacity: 0;
		transition:
			max-height 0.25s ease,
			padding-top 0.25s ease,
			opacity 0.25s ease;
	}

	.piano__settings .piano__field:hover .piano__hint,
	.piano__settings .piano__field:focus-within .piano__hint {
		max-height: 72px;
		padding-top: 2px;
		opacity: 1;
	}

	/* 触屏没有 hover：说明常显，不然等于没有 */
	@media (hover: none) {
		.piano__settings .piano__hint {
			max-height: none;
			padding-top: 2px;
			opacity: 1;
		}
	}

	.piano__field {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.piano__label {
		font-size: 11px;
		letter-spacing: 0.14em;
		color: rgba(255, 255, 255, 0.42);
	}

	.piano__chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: center;
	}

	.piano__chip {
		padding: 6px 12px;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.05);
		color: rgba(255, 255, 255, 0.78);
		font-size: 12px;
		cursor: pointer;
		transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
	}

	.piano__chip:hover {
		border-color: rgb(var(--piano-rgb) / 0.5);
		color: #fff;
	}

	.piano__chip.is-on {
		border-color: rgb(var(--piano-rgb) / 0.75);
		background: rgb(var(--piano-rgb) / 0.24);
		color: #fff;
	}

	.piano__value {
		font-size: 12px;
		font-weight: 600;
		color: rgb(var(--piano-text-rgb) / 0.95);
	}

	.piano__hint {
		margin: 0;
		font-size: 11px;
		line-height: 1.6;
		color: rgba(255, 255, 255, 0.42);
	}

	.piano__range {
		flex: 1 1 auto;
		min-width: 120px;
		height: 4px;
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.16);
		accent-color: var(--piano-accent);
	}

	/* ── 当前发声 readout ── */
	.piano__readout {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		min-height: 44px;
		padding: 8px 12px;
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 14px;
		background: rgba(0, 0, 0, 0.18);
	}

	.piano__idle {
		font-size: 12px;
		color: rgba(255, 255, 255, 0.38);
	}

	.piano__note {
		display: inline-flex;
		gap: 6px;
		align-items: baseline;
		padding: 4px 10px;
		border: 1px solid rgb(var(--piano-rgb) / 0.45);
		border-radius: 9999px;
		background: rgb(var(--piano-rgb) / 0.16);
		animation: piano-pop 0.18s ease;
	}

	.piano__note b {
		font-size: 13px;
		font-weight: 700;
		color: #fff;
	}

	.piano__note i {
		font-style: normal;
		font-size: 11px;
		color: rgba(255, 255, 255, 0.62);
	}

	@keyframes piano-pop {
		from {
			opacity: 0;
			transform: translateY(3px) scale(0.96);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	/* ── 琴键 ── */
	/* 3D 舞台：琴键靠 .piano__keys 的倾角 + 键体的 translateZ 抬起，
	   按下时往下沉 —— 比纯平面多一层"立起来的琴"的空间感。
	   注意：这里不能写 perspective —— 透视只作用于**直接子元素**，
	   中间隔着 .piano__scroll，键盘其实拿不到它（画面看不出任何变化），
	   但浏览器做命中测试时却会把它算进去：越靠两端的键，可点区域离
	   画面越远，最左边的第一个白键（Z）点下去命中的是旁边的黑键或 X。
	   去掉这两个声明后，命中区域重新和画面严丝合缝。 */
	.piano__stage {
		position: relative;
	}

	.piano__keys {
		position: relative;
		display: flex;
		height: clamp(150px, 25vh, 230px);
		/* 每个白键至少 30px（触摸目标下限），键多到放不下时靠横向滚动 */
		min-width: calc(var(--white-count, 15) * 30px + 8px);
		padding: 10px 4px 4px;
		/* 黑键宽度按白键数量换算：真实钢琴黑键约等于白键宽度的 58% */
		--white-count: 29;
		border-radius: 18px;
		background: linear-gradient(180deg, #2a1e14 0%, #150e08 62%, #0c0805 100%);
		box-shadow:
			0 34px 70px -30px rgba(0, 0, 0, 0.95),
			inset 0 1px 0 rgba(255, 255, 255, 0.08);
		transform: rotateX(15deg);
		transform-style: preserve-3d;
		transform-origin: 50% 0%;
		user-select: none;
		touch-action: none;
	}

	.piano__key {
		position: relative;
		padding: 0;
		border: none;
		cursor: pointer;
		transform-style: preserve-3d;
		/* 入场：琴键按顺序落下。用 translate 而不是 transform，
		   免得和键体的 translateZ 抬升打架 */
		animation: piano-key-in 0.42s cubic-bezier(0.22, 0.68, 0.32, 1) both;
		animation-delay: calc(var(--i, 0) * 14ms);
		transition:
			background-color 0.12s ease,
			transform 0.09s ease,
			box-shadow 0.14s ease,
			filter 0.12s ease;
	}

	.piano__key:focus-visible {
		outline: 2px solid var(--piano-accent);
		outline-offset: 2px;
	}

	@keyframes piano-key-in {
		from {
			opacity: 0;
			translate: 0 -16px;
		}
		to {
			opacity: 1;
			translate: 0 0;
		}
	}

	.piano__key--white {
		flex: 1 1 0;
		min-width: 0;
		margin-right: 2px;
		border-radius: 0 0 8px 8px;
		/* 四停靠渐变换出象牙质感：顶部亮、中部温润、靠近下沿转灰。
		   色相偏冷（微蓝的白）—— 暖白会把整页拉回暖调，二次元底色要的是冷 */
		background: linear-gradient(
			180deg,
			#fdfdff 0%,
			#f3f5fa 12%,
			#e7eaf2 72%,
			#ded6c4 100%
		);
		/* 0 8px 0 画出键体下沿的厚度；inset 右侧一条细线分开相邻键 */
		box-shadow:
			inset -1px 0 0 rgba(122, 101, 74, 0.16),
			inset 0 1px 0 rgba(255, 255, 255, 0.9),
			0 8px 0 #bdb09a,
			0 12px 14px -8px rgba(0, 0, 0, 0.6);
		transform: translateZ(10px);
	}

	/* 顶部高光条：让白键看起来是"立起来的象牙"，而不是一块平面 */
	.piano__key--white::after {
		content: "";
		position: absolute;
		inset: 0 0 auto 0;
		height: 3px;
		border-radius: 0 0 3px 3px;
		background: linear-gradient(180deg, rgba(255, 255, 255, 0.95), rgba(255, 255, 255, 0));
		pointer-events: none;
	}

	.piano__key--white:hover {
		background: linear-gradient(
			180deg,
			#fffdf8 0%,
			#fbf5ea 12%,
			#f6efdf 72%,
			#e3dbc9 100%
		);
	}

	.piano__key--white.is-down {
		background: linear-gradient(180deg, #f7c98a 0%, #e09a4c 100%);
		/* 力度直接看得见：越大光晕越大越亮，键体也压得越低 */
		box-shadow:
			0 2px 0 #a9712f,
			0 4px 10px -6px rgba(0, 0, 0, 0.6),
			0 0 calc(8px + var(--vel, 1) * 26px) var(--piano-glow);
		filter: brightness(calc(0.93 + var(--vel, 1) * 0.17));
		transform: translateZ(calc(2px - var(--vel, 1) * 1.5px));
	}

	.piano__key--black {
		position: absolute;
		top: 8px;
		/* 宽度跟着白键数量走：白键 58% ≈ 真实钢琴比例 */
		width: calc(58% / var(--white-count, 15));
		height: 62%;
		border-radius: 0 0 6px 6px;
		/* 黑键走冷蓝黑：原来的暖棕黑是"黑金"那股厚重感的来源之一 */
		background: linear-gradient(180deg, #3a4260 0%, #232a44 46%, #141a2e 100%);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.16),
			inset 0 -2px 4px rgba(0, 0, 0, 0.5),
			0 8px 0 #0b0f1c,
			0 14px 16px -8px rgba(6, 10, 22, 0.7);
		/* 黑键抬得更高，形成立体的琴键高低差 */
		transform: translateX(-50%) translateZ(24px);
		z-index: 2;
	}

	/* 黑键顶部的磨砂高光 */
	.piano__key--black::after {
		content: "";
		position: absolute;
		inset: 0 0 auto 0;
		height: 42%;
		border-radius: inherit;
		background: linear-gradient(180deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0));
		pointer-events: none;
	}

	.piano__key--black:hover {
		background: linear-gradient(180deg, #5b5045 0%, #2f2723 46%, #1a1611 100%);
	}

	.piano__key--black.is-down {
		background: linear-gradient(180deg, var(--piano-on-1) 0%, var(--piano-on-2) 100%);
		box-shadow:
			0 2px 0 #7d5322,
			0 0 calc(8px + var(--vel, 1) * 26px) var(--piano-glow);
		transform: translateX(-50%) translateZ(calc(14px - var(--vel, 1) * 1.5px));
	}

	.piano__key-label {
		position: absolute;
		bottom: 8px;
		left: 50%;
		transform: translateX(-50%);
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.04em;
		color: rgba(42, 50, 70, 0.62);
		pointer-events: none;
	}

	.piano__key--black .piano__key-label {
		bottom: 6px;
		color: rgba(255, 255, 255, 0.55);
	}

	.piano__key--white.is-down .piano__key-label {
		color: rgba(50, 30, 10, 0.8);
	}

	.piano__key-note {
		position: absolute;
		top: 8px;
		left: 50%;
		transform: translateX(-50%);
		font-size: 10px;
		color: rgba(60, 45, 30, 0.45);
		pointer-events: none;
	}

	/* ── 图例 ── */
	.piano__legend {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}

	.piano__legend-title {
		font-size: 11px;
		letter-spacing: 0.14em;
		color: rgba(255, 255, 255, 0.42);
	}

	.piano__legend-list {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.piano__legend-item {
		display: inline-flex;
		gap: 5px;
		align-items: baseline;
		padding: 3px 8px;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 7px;
		background: rgba(255, 255, 255, 0.05);
		font-size: 10px;
	}

	.piano__legend-item b {
		font-weight: 700;
		color: rgb(var(--piano-text-rgb) / 0.95);
	}

	.piano__legend-item i {
		font-style: normal;
		color: rgba(255, 255, 255, 0.5);
	}

	.piano__legend-item.is-black {
		border-color: rgba(255, 255, 255, 0.06);
		background: rgba(0, 0, 0, 0.25);
	}

	.piano__credit {
		flex: 1 1 100%;
		font-size: 10px;
		line-height: 1.7;
		color: rgba(255, 255, 255, 0.3);
	}

	.piano__credit a {
		color: rgb(var(--piano-text-rgb) / 0.75);
		text-decoration: none;
	}

	.piano__credit a:hover {
		text-decoration: underline;
	}

	/* ── 飞出的音符 ── */
	.piano__fly-layer {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 3;
	}

	.piano__fly {
		position: absolute;
		bottom: 24%;
		display: inline-flex;
		gap: 5px;
		align-items: baseline;
		padding: 4px 10px;
		border: 1px solid rgba(255, 255, 255, 0.24);
		border-radius: 9999px;
		background: linear-gradient(140deg, rgb(var(--piano-glow-rgb) / 0.96), rgba(220, 138, 60, 0.92));
		color: #2b1a0a;
		font-size: 12px;
		white-space: nowrap;
		box-shadow: 0 12px 24px -10px rgba(0, 0, 0, 0.85);
		transform: translateX(-50%);
		animation: piano-fly 1.5s cubic-bezier(0.22, 0.68, 0.32, 1) forwards;
	}

	.piano__fly b {
		font-weight: 700;
	}

	.piano__fly i {
		font-style: normal;
		font-size: 11px;
		opacity: 0.7;
	}

	@keyframes piano-fly {
		0% {
			opacity: 0;
			transform: translate(-50%, 12px) scale(0.7) rotate(-5deg);
		}
		18% {
			opacity: 1;
			transform: translate(-50%, -8px) scale(1.08) rotate(0deg);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -130px) scale(0.92) rotate(4deg);
		}
	}

	/* ── 曲库 ── */
	.piano__library {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 16px;
		background: rgba(255, 255, 255, 0.04);
	}

	.piano__library-head {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		align-items: center;
		justify-content: space-between;
	}

	.piano__library-tools {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}

	.piano__search {
		width: clamp(150px, 22vw, 240px);
		padding: 6px 12px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 9999px;
		background: rgba(0, 0, 0, 0.28);
		color: rgba(255, 255, 255, 0.9);
		font-size: 12px;
	}

	.piano__search::placeholder {
		color: rgba(255, 255, 255, 0.34);
	}

	.piano__search:focus {
		outline: none;
		border-color: var(--piano-accent);
	}

	.piano__songs {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
		gap: 8px;
		max-height: 30vh;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}

	/* 没有匹配结果时占满一行，别让网格塌成一条线 */
	.piano__songs-empty {
		grid-column: 1 / -1;
		padding: 18px 4px;
		font-size: 12px;
		text-align: center;
		color: rgba(255, 255, 255, 0.45);
	}

	.piano__song {
		display: flex;
		gap: 10px;
		align-items: center;
		width: 100%;
		padding: 8px 10px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 12px;
		background: rgba(255, 255, 255, 0.04);
		color: rgba(255, 255, 255, 0.86);
		text-align: left;
		cursor: pointer;
		transition:
			border-color 0.2s ease,
			background-color 0.2s ease,
			transform 0.2s ease;
	}

	/* 键盘选中的那一张：跟 hover 分开（不跟着鼠标跑） */
	.piano__song.is-cursor {
		border-color: rgb(var(--piano-soft-rgb) / 0.65);
		background: rgb(var(--piano-soft-rgb) / 0.1);
	}

	/* 旋律轮廓：一条缩略折线，看得出起伏就够 */
	.piano__song-roll {
		flex: 0 0 62px;
		height: 38px;
		padding: 3px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 8px;
		background: rgba(0, 0, 0, 0.3);
	}

	.piano__song-roll svg {
		display: block;
		width: 100%;
		height: 100%;
	}

	.piano__song-roll polyline {
		fill: none;
		stroke: var(--piano-accent);
		stroke-width: 2.5;
		stroke-linecap: round;
		stroke-linejoin: round;
		/* 折线被非等比拉伸，用它把线宽固定住 */
		vector-effect: non-scaling-stroke;
	}

	.piano__song-body {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.piano__song-foot {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: center;
	}

	/* 难度：三段小条，比三颗星更省地方、也更好扫 */
	.piano__song-diff {
		display: inline-flex;
		gap: 2px;
		align-items: center;
	}

	.piano__song-diff i {
		width: 10px;
		height: 3px;
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.18);
	}

	.piano__song-diff i.is-on {
		background: var(--piano-accent);
	}

	.piano__song-best {
		padding: 1px 6px;
		border: 1px dashed rgb(var(--piano-rgb) / 0.4);
		border-radius: 9999px;
		font-size: 10px;
		color: rgb(var(--piano-soft-rgb) / 0.9);
	}

	.piano__song:hover {
		border-color: rgb(var(--piano-rgb) / 0.45);
		background: rgb(var(--piano-rgb) / 0.1);
		transform: translateY(-1px);
	}

	.piano__song.is-on {
		border-color: rgb(var(--piano-rgb) / 0.7);
		background: rgb(var(--piano-rgb) / 0.16);
	}

	.piano__song.is-playing {
		animation: piano-glow 1.6s ease-in-out infinite;
	}

	@keyframes piano-glow {
		0%,
		100% {
			box-shadow:
				0 0 0 1px rgb(var(--piano-rgb) / 0.45),
				0 10px 24px -14px rgb(var(--piano-rgb) / 0.7);
		}
		50% {
			box-shadow:
				0 0 0 1px rgb(var(--piano-rgb) / 0.85),
				0 12px 30px -12px rgb(var(--piano-rgb) / 1);
		}
	}

	.piano__song-title {
		display: flex;
		gap: 6px;
		align-items: center;
		font-size: 13px;
		font-weight: 600;
	}

	.piano__song-meta {
		font-size: 11px;
		color: rgba(255, 255, 255, 0.5);
	}

	.piano__song-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.piano__tag {
		padding: 1px 7px;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 9999px;
		font-size: 10px;
		font-style: normal;
		color: rgba(255, 255, 255, 0.6);
	}

	/* ── 播放条 ── */
	.piano__player {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		padding: 10px 14px;
		border: 1px solid rgb(var(--piano-rgb) / 0.28);
		border-radius: 14px;
		background: linear-gradient(140deg, rgb(var(--piano-rgb) / 0.14), rgba(255, 255, 255, 0.03));
	}

	.piano__player-info {
		display: flex;
		flex-direction: column;
		min-width: 130px;
	}

	.piano__player-info b {
		font-size: 14px;
	}

	.piano__player-info span {
		font-size: 11px;
		color: rgba(255, 255, 255, 0.5);
	}

	.piano__player-ctrl {
		display: flex;
		gap: 8px;
	}

	.piano__player-tempo {
		display: flex;
		gap: 8px;
		align-items: center;
		font-size: 11px;
		color: rgba(255, 255, 255, 0.55);
	}

	.piano__player-tempo b {
		color: rgb(var(--piano-text-rgb) / 0.95);
	}

	.piano__player-bar {
		flex: 1 1 160px;
		height: 6px;
		overflow: hidden;
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.12);
	}

	.piano__player-bar i {
		display: block;
		height: 100%;
		border-radius: 9999px;
		background: linear-gradient(90deg, var(--piano-beam), var(--piano-accent-2));
		transition: width 0.1s linear;
	}

	.piano__btn--gold {
		border-color: rgb(var(--piano-rgb) / 0.6);
		background: linear-gradient(140deg, var(--piano-beam), var(--piano-accent-2));
		color: #2b1a0a;
		font-weight: 600;
	}

	.piano__btn--gold:hover {
		background: linear-gradient(140deg, var(--piano-beam), var(--piano-accent-2));
		color: #2b1a0a;
		filter: brightness(1.07);
	}

	/* ── 88 键概览条 ── */
	.piano__overview {
		position: relative;
		display: block;
		width: 100%;
		height: 30px;
		padding: 0;
		overflow: hidden;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 8px;
		background: rgba(0, 0, 0, 0.32);
		cursor: pointer;
		transition: border-color 0.2s ease, background-color 0.2s ease;
	}

	.piano__overview:hover {
		border-color: rgb(var(--piano-rgb) / 0.45);
		background: rgba(0, 0, 0, 0.44);
	}

	/* 52 个白键均分整条宽度（不留 gap / padding），这样按百分比定位的音域带
	   与视野框才能和琴键格子严格对齐 */
	.piano__overview-keys {
		display: flex;
		box-sizing: border-box;
		height: 100%;
		padding: 5px 0;
	}

	.piano__overview-keys i {
		flex: 1 1 0;
		min-width: 0;
		background: rgba(255, 255, 255, 0.18);
		box-shadow: inset -1px 0 0 rgba(0, 0, 0, 0.45);
	}

	/* 曲目音域：这首曲子占的那一段（冷色，和暖金的视野框区分开） */
	.piano__overview-song {
		position: absolute;
		top: 4px;
		bottom: 4px;
		border-radius: 3px;
		background: rgba(127, 210, 232, 0.32);
		box-shadow: 0 0 10px rgba(127, 210, 232, 0.35);
		pointer-events: none;
	}

	/* C 刻度：小竖标 + 音名，定位八度用 */
	.piano__overview-tick {
		position: absolute;
		bottom: 2px;
		font-size: 8px;
		line-height: 1;
		color: rgba(255, 255, 255, 0.5);
		transform: translateX(-50%);
		pointer-events: none;
	}

	.piano__overview-tick::before {
		position: absolute;
		left: 50%;
		bottom: 9px;
		width: 1px;
		height: 7px;
		background: rgba(255, 255, 255, 0.28);
		content: "";
	}

	.piano__overview-window {
		position: absolute;
		top: 0;
		bottom: 0;
		border: 1px solid rgb(var(--piano-rgb) / 0.85);
		border-radius: 6px;
		background: rgb(var(--piano-rgb) / 0.14);
		pointer-events: none;
		transition: left 0.25s ease, width 0.25s ease;
	}

	.piano__overview-dot {
		position: absolute;
		bottom: 3px;
		width: 4px;
		height: 12px;
		margin-left: -2px;
		border-radius: 2px;
		background: var(--piano-beam);
		box-shadow: 0 0 8px rgb(var(--piano-glow-rgb) / 0.9);
	}

	/* 窄屏时横向滚动，保证每个白键都还按得下 */
	.piano__scroll {
		overflow-x: auto;
		overflow-y: hidden;
		padding-bottom: 4px;
	}

	.piano__scroll::-webkit-scrollbar {
		height: 6px;
	}

	.piano__scroll::-webkit-scrollbar-thumb {
		border-radius: 9999px;
		background: rgb(var(--piano-rgb) / 0.45);
	}

	/* ────────────────────────────────────────────────
	 * 舞台主题变量：暖金（默认）/ 霓虹紫
	 * 把金色抽成变量之后，切换主题只要换一组值
	 * ────────────────────────────────────────────────*/
	.piano {
		/* 界面配色的分量形式：界面里几十处半透明色都写成 rgb(var(--piano-rgb) / a)，
		   于是换主题只要改这几行，不用去逐个替换颜色。

		   配色跟站点一致：冷色（--piano-rgb 一族）负责结构 —— 边框、面板、静态状态；
		   暖色（accent / on / beam / glow）只在**按下、发声、判定**这些状态里出现。
		   暖金是"此刻有人弹"的信号，不是背景色。 */
		--piano-rgb: 90 106 154;
		--piano-soft-rgb: 154 168 200;
		--piano-text-rgb: 184 194 216;
		--piano-glow-rgb: 232 185 138;
		--piano-accent: #e8b98a;
		--piano-accent-2: #d19a5a;
		--piano-accent-soft: rgb(var(--piano-rgb) / 0.28);
		--piano-glow: rgb(var(--piano-glow-rgb) / 0.9);
		--piano-on-1: #f2d9bc;
		--piano-on-2: #e8b98a;
		--piano-beam: #e8b98a;
	}

	/* 霓虹紫：整套换色，不只是舞台 —— HUD、曲库、结算、设置跟着一起变 */
	.piano.theme-neon {
		--piano-rgb: 183 139 255;
		--piano-soft-rgb: 209 180 255;
		--piano-text-rgb: 196 181 253;
		--piano-glow-rgb: 176 140 255;
		--piano-accent: #b78bff;
		--piano-accent-2: #7c4dff;
		--piano-accent-soft: rgb(var(--piano-rgb) / 0.32);
		--piano-glow: rgb(var(--piano-glow-rgb) / 0.95);
		--piano-on-1: #c9a6ff;
		--piano-on-2: #7c4dff;
		--piano-beam: #9d6bff;
	}

	/* 按下的键、飞出的音符、进度条等统一走变量 */
	.piano .piano__key--white.is-down {
		background: linear-gradient(180deg, var(--piano-on-1) 0%, var(--piano-on-2) 100%);
	}

	.piano .piano__key--black.is-down {
		background: linear-gradient(180deg, var(--piano-on-1) 0%, var(--piano-on-2) 100%);
	}

	.piano .piano__fly {
		border-color: rgba(255, 255, 255, 0.28);
		background: linear-gradient(140deg, var(--piano-on-1), var(--piano-on-2));
	}

	.piano .piano__player-bar i {
		background: linear-gradient(90deg, var(--piano-beam), var(--piano-accent-2));
	}

	.piano .piano__btn--gold {
		border-color: var(--piano-accent);
		background: linear-gradient(140deg, var(--piano-beam), var(--piano-accent-2));
	}

	.piano .piano__overview-window {
		border-color: var(--piano-accent);
		background: var(--piano-accent-soft);
	}

	.piano .piano__overview-dot {
		background: var(--piano-beam);
		box-shadow: 0 0 8px var(--piano-glow);
	}

	/* ── 舞台：琴键上方的 falling 区域 ── */
	.piano__rain-area {
		position: relative;
		height: clamp(120px, 19vh, 210px);
		overflow: hidden;
	}

	/* 跑道：给瀑布一个时间刻度（不清唱时淡出，免得空跑道上挂一串线） */
	.piano__runway {
		position: absolute;
		inset: 0;
		overflow: hidden;
		opacity: 0;
		transition: opacity 0.4s ease;
		pointer-events: none;
	}

	.piano__runway.is-on {
		opacity: 1;
	}

	.piano__runway i {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(-1 * var(--beat-h, 60px));
		height: calc(100% + var(--beat-h, 60px) * 2);
		/* 往回多铺一拍的余量，平移一拍后无缝接上 */
		animation: runway-scroll var(--beat-ms, 600ms) linear infinite paused;
	}

	.piano__runway-grid {
		background: repeating-linear-gradient(
			to bottom,
			rgb(var(--piano-soft-rgb) / 0.22) 0 1px,
			transparent 1px var(--beat-h, 60px)
		);
	}

	.piano__runway-bars {
		background: repeating-linear-gradient(
			to bottom,
			rgb(var(--piano-soft-rgb) / 0.46) 0 2px,
			transparent 2px calc(var(--beat-h, 60px) * 4)
		);
		/* 负延时 = 把这个图案往下挪几拍，好让亮线落在小节头上 */
		animation-delay: calc(-1 * var(--bar-delay, 0ms));
	}

	.piano__runway.is-on i {
		animation-play-state: running;
	}

	@keyframes runway-scroll {
		from {
			transform: translateY(0);
		}
		to {
			transform: translateY(var(--beat-h, 60px));
		}
	}

	/* 琴床上方的发光横带，强度跟着同时发声的音数走 */
	.piano__beam {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 3px;
		border-radius: 9999px;
		background: linear-gradient(
			90deg,
			transparent,
			var(--piano-beam) 18%,
			var(--piano-glow) 50%,
			var(--piano-beam) 82%,
			transparent
		);
		box-shadow: 0 0 22px var(--piano-glow);
		opacity: calc(0.22 + 0.78 * var(--power, 0));
		transform: scaleY(calc(1 + var(--power, 0) * 0.9));
		transition: opacity 0.2s ease, transform 0.2s ease;
	}

	.piano__beam.is-on {
		animation: beam-breathe 1.8s ease-in-out infinite;
	}

	@keyframes beam-breathe {
		0%,
		100% {
			filter: brightness(1);
		}
		50% {
			filter: brightness(1.35);
		}
	}

	/* 落下的音符条 */
	.piano__rain {
		position: absolute;
		inset: 0;
	}

	.piano__rain-bar {
		position: absolute;
		bottom: 0;
		width: 9px;
		margin-left: -4.5px;
		animation: rain-fall var(--fall, 600ms) linear forwards;
	}

	/* 条身放在伪元素上：缩放只作用在它身上，
	   挂在同一个元素上的键位字符就不会被 scaleY 压扁了 */
	.piano__rain-bar::before {
		position: absolute;
		inset: 0;
		border-radius: 5px;
		background: linear-gradient(180deg, var(--piano-accent-soft), var(--piano-accent));
		box-shadow: 0 0 14px var(--piano-accent-soft);
		transform-origin: 50% 100%;
		animation: rain-grow var(--fall, 600ms) linear forwards;
		content: "";
	}

	/* 这一层按不到的音（没有键位字符）：条身压暗，一眼能看出"这根不用管" */
	.piano__rain-bar.is-blank::before {
		background: linear-gradient(180deg, rgba(255, 255, 255, 0.18), rgba(255, 255, 255, 0.06));
		box-shadow: none;
	}

	/* 条上的键位字符：该按哪颗键，最直接的提示 */
	.piano__rain-key {
		position: absolute;
		left: 50%;
		bottom: 3px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		border: 1px solid rgba(255, 214, 160, 0.45);
		border-radius: 5px;
		background: rgba(18, 12, 6, 0.86);
		color: rgb(255 231 194 / 0.98);
		font-size: 11px;
		font-weight: 700;
		line-height: 1;
		white-space: nowrap;
		transform: translateX(-50%);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
	}

	@keyframes rain-fall {
		0% {
			opacity: 0;
			transform: translateY(-260px);
		}
		14% {
			opacity: 1;
		}
		86% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: translateY(0);
		}
	}

	@keyframes rain-grow {
		from {
			transform: scaleY(0.55);
		}
		to {
			transform: scaleY(1);
		}
	}

	/* 命中星芒 */
	.piano__sparks {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 0;
	}

	.piano__spark {
		position: absolute;
		bottom: 0;
		width: var(--size, 4px);
		height: var(--size, 4px);
		border-radius: 50%;
		background: var(--piano-glow);
		box-shadow: 0 0 8px var(--piano-glow);
		animation: spark-fly 0.9s cubic-bezier(0.16, 0.84, 0.44, 1) forwards;
	}

	@keyframes spark-fly {
		0% {
			opacity: 1;
			transform: translate(-50%, 0) scale(0.5);
		}
		70% {
			opacity: 0.9;
		}
		100% {
			opacity: 0;
			transform: translate(calc(-50% + var(--tx, 0px)), var(--ty, -20px)) scale(1.15);
		}
	}

	/* ── 移动端 ── */
	@media (max-width: 768px) {
		.piano__bar {
			align-items: flex-start;
		}

		.piano__brand h1 {
			font-size: 19px;
		}

		.piano__keys {
			height: clamp(130px, 26vh, 190px);
		}

		.piano__songs {
			grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
			max-height: 32vh;
		}

		.piano__fly {
			font-size: 11px;
		}

		.piano__key-label {
			bottom: 5px;
			font-size: 9px;
		}

		.piano__key-note {
			display: none;
		}

		.piano__legend-item {
			font-size: 9px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.piano__key,
		.piano__btn,
		.piano__chip,
		.piano__note {
			transition: none;
			animation: none;
		}
	}

	/* ── 设置抽屉遮罩：只在窄屏显示，点一下收起面板 ── */
	.piano__scrim {
		display: none;
		position: fixed;
		inset: 0;
		z-index: 39;
		padding: 0;
		border: none;
		background: rgba(0, 0, 0, 0.52);
		cursor: pointer;
		animation: piano-fade-in 0.2s ease;
	}

	@keyframes piano-fade-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	/* ── 琴键倒影 ──
	   只让滚动容器自身反射一层柔光，比复制一份琴键 DOM 便宜得多；
	   Firefox 不支持 -webkit-box-reflect，会直接忽略。 */
	@media (min-width: 900px) {
		.piano__scroll {
			-webkit-box-reflect: below 10px
				linear-gradient(transparent 58%, rgba(255, 255, 255, 0.18));
		}
	}

	/* ── 移动端：设置面板变成底部抽屉 ── */
	@media (max-width: 768px) {
		.piano__scrim {
			display: block;
		}

		.piano__settings {
			position: fixed;
			inset: auto 0 0 0;
			z-index: 40;
			grid-template-columns: 1fr;
			max-height: 62vh;
			margin: 0;
			padding: 14px 16px calc(18px + env(safe-area-inset-bottom));
			border-bottom: none;
			border-radius: 18px 18px 0 0;
			background: linear-gradient(180deg, rgba(30, 21, 14, 0.98), rgba(16, 11, 7, 0.99));
			backdrop-filter: blur(14px);
			box-shadow: 0 -18px 44px -22px rgba(0, 0, 0, 0.95);
			overflow-y: auto;
			overscroll-behavior: contain;
			animation: piano-drawer-up 0.3s cubic-bezier(0.22, 0.68, 0.32, 1);
		}

		/* 抽屉顶部的抓手条 */
		.piano__settings::before {
			content: "";
			position: sticky;
			top: 0;
			display: block;
			width: 44px;
			height: 4px;
			margin: -4px auto 4px;
			border-radius: 9999px;
			background: rgba(255, 255, 255, 0.22);
			grid-column: 1 / -1;
		}

		.piano__keys {
			/* 两个八度时每键更宽；28px 是触屏能稳稳按住的宽度 */
			min-width: calc(var(--white-count, 15) * 28px + 8px);
		}

		/* 操作按钮在窄屏挤成两行很难看，改成一行横滑 */
		.piano__actions {
			width: 100%;
			flex-wrap: nowrap;
			overflow-x: auto;
			padding-bottom: 4px;
			scrollbar-width: none;
		}

		.piano__actions::-webkit-scrollbar {
			display: none;
		}

		.piano__actions .piano__btn {
			flex: 0 0 auto;
			white-space: nowrap;
		}
	}

	@keyframes piano-drawer-up {
		from {
			transform: translateY(100%);
			opacity: 0.4;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	/* ── 横屏手机：舞台让位给琴键，曲库横排 ── */
	@media (orientation: landscape) and (max-height: 560px) {
		.piano__rain-area {
			height: 84px;
		}

		.piano__keys {
			height: clamp(110px, 34vh, 150px);
		}

		.piano__songs {
			grid-auto-flow: column;
			grid-auto-columns: minmax(200px, 1fr);
			grid-template-columns: none;
			overflow-x: auto;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.piano__scrim,
		.piano__settings {
			animation: none;
		}
	}

	/* ── 键位提示：不可弹的键、即将到来的键 ──
	   当前键位层只有两个八度，视野里另外那半边键盘按不到 ——
	   以前靠整键压暗来区分，现在明暗与可弹键保持一致（键盘看起来是一整排），
	   "这一层弹不到"只留在 hover 的 tooltip 里；
	   即将到来的音提前点亮，给人留出找键的时间（字符在瀑布条上）。 */
	.piano__key.is-coming:not(.is-down) {
		box-shadow:
			inset 0 0 0 2px rgb(var(--piano-soft-rgb) / 0.55),
			0 0 18px -4px var(--piano-glow);
	}

	/* 长音按住中：外圈呼吸，提示"别松手" */
	.piano__key.is-holding::after {
		position: absolute;
		inset: 3px;
		border: 2px solid var(--piano-accent);
		border-radius: 8px;
		opacity: 0.9;
		pointer-events: none;
		animation: hold-breathe 0.9s ease-in-out infinite;
		content: "";
	}

	@keyframes hold-breathe {
		0%,
		100% {
			opacity: 0.4;
			transform: scale(0.98);
		}
		50% {
			opacity: 1;
			transform: scale(1);
		}
	}

	/* 判定进行中：键位字符变成主角 —— 这段时间全靠它找键 */
	.piano.is-judging .piano__key-label {
		font-size: 12px;
		font-weight: 800;
	}

	.piano.is-judging .piano__key--white .piano__key-label {
		color: rgba(38, 22, 8, 0.92);
	}

	.piano.is-judging .piano__key--black .piano__key-label {
		color: rgba(255, 236, 208, 0.95);
	}

/* ── 音阶指南：调外音压暗（按下的瞬间仍然照常亮起来） ── */
	.piano__key.is-out:not(.is-down) {
		filter: saturate(0.55) brightness(0.86);
	}

	.piano__key--white.is-out:not(.is-down) {
		background: linear-gradient(180deg, #eae7e0 0%, #ded9d0 72%, #cfcabd 100%);
	}

	.piano__key--black.is-out:not(.is-down) {
		background: linear-gradient(180deg, #3a332c 0%, #221d19 46%, #141110 100%);
	}

	/* ── 和弦名 / 延音指示灯 ── */
	.piano__chord {
		margin-left: auto;
		padding: 4px 12px;
		border: 1px solid rgb(var(--piano-rgb) / 0.4);
		border-radius: 9999px;
		background: rgb(var(--piano-rgb) / 0.14);
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.04em;
		color: rgb(var(--piano-soft-rgb) / 0.95);
		animation: piano-pop 0.18s ease;
	}

	.piano__sustain {
		padding: 4px 10px;
		border: 1px solid rgba(255, 255, 255, 0.18);
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.08);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.14em;
		color: rgba(255, 255, 255, 0.75);
		animation: piano-pop 0.18s ease;
	}

	/* 延音踏下时：琴床光带更亮 */
	.piano__stage.is-sustain .piano__beam {
		box-shadow: 0 0 34px var(--piano-glow);
		filter: brightness(1.2);
	}

	/* ── 彩蛋提示：浮在页面底部，点一下去听整首 ── */
	.piano__cheer {
		position: fixed;
		left: 50%;
		bottom: clamp(18px, 4vh, 40px);
		z-index: 45;
		display: inline-flex;
		align-items: baseline;
		gap: 8px;
		padding: 10px 18px;
		border: 1px solid rgb(var(--piano-rgb) / 0.55);
		border-radius: 9999px;
		background: linear-gradient(140deg, rgb(var(--piano-glow-rgb) / 0.96), rgba(220, 138, 60, 0.92));
		color: #2b1a0a;
		font-size: 13px;
		cursor: pointer;
		box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.9);
		transform: translateX(-50%);
		animation: piano-cheer-in 0.32s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	.piano__cheer i {
		font-style: normal;
		font-size: 11px;
		opacity: 0.72;
	}

	@keyframes piano-cheer-in {
		from {
			opacity: 0;
			transform: translate(-50%, 16px) scale(0.94);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0) scale(1);
		}
	}

	/* ── 录音条 ── */
	.piano__rec {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		padding: 8px 12px;
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 14px;
		background: rgba(255, 255, 255, 0.03);
	}

	.piano__btn--rec {
		border-color: rgba(255, 120, 100, 0.35);
	}

	.piano__btn--rec.is-rec {
		border-color: rgba(255, 96, 80, 0.85);
		background: rgba(255, 96, 80, 0.22);
		color: #fff;
		animation: rec-pulse 1.2s ease-in-out infinite;
	}

	@keyframes rec-pulse {
		0%,
		100% {
			box-shadow: 0 0 0 0 rgba(255, 96, 80, 0.5);
		}
		50% {
			box-shadow: 0 0 0 6px rgba(255, 96, 80, 0);
		}
	}

	.piano__rec-live {
		font-size: 12px;
		font-weight: 600;
		color: rgba(255, 130, 110, 0.95);
	}

	.piano__rec-info {
		font-size: 12px;
		color: rgba(255, 255, 255, 0.6);
	}

	.piano__rec-status {
		margin-left: auto;
		font-size: 11px;
		color: rgb(var(--piano-text-rgb) / 0.9);
		animation: piano-pop 0.2s ease;
	}

	/* ── 练习：循环标记、下一音提示 ── */
	.piano__loop-tag,
	.piano__next {
		padding: 4px 10px;
		border: 1px solid rgb(var(--piano-rgb) / 0.35);
		border-radius: 9999px;
		font-size: 11px;
		color: rgba(255, 255, 255, 0.8);
	}

	.piano__next b {
		font-size: 12px;
		color: rgb(var(--piano-soft-rgb) / 0.98);
	}

	/* 键位字符：比音名更要紧，单独给一块小牌子 */
	.piano__next i {
		margin-left: 6px;
		padding: 1px 6px;
		border-radius: 5px;
		background: rgb(var(--piano-soft-rgb) / 0.16);
		font-style: normal;
		font-size: 11px;
		font-weight: 700;
		color: rgb(255 231 194 / 0.98);
	}

	/* 下一个该弹的音：在琴键上轻轻呼吸 */
	.piano__key.is-hint::before {
		content: "";
		position: absolute;
		inset: 2px;
		border: 2px solid var(--piano-accent);
		border-radius: 6px;
		pointer-events: none;
		animation: hint-breathe 1.1s ease-in-out infinite;
	}

	@keyframes hint-breathe {
		0%,
		100% {
			opacity: 0.35;
		}
		50% {
			opacity: 0.95;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.piano__btn--rec.is-rec,
		.piano__key.is-hint::before {
			animation: none;
		}
	}

	/* ── 节奏游戏：HUD / 判定提示 / 倒计时 / 结算 ── */
	.piano__hud {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		padding: 8px 12px;
		border: 1px solid rgb(var(--piano-rgb) / 0.3);
		border-radius: 14px;
		background: linear-gradient(
			140deg,
			rgb(var(--piano-rgb) / 0.12),
			rgba(255, 255, 255, 0.03)
		);
	}

	.piano__hud-item {
		display: inline-flex;
		gap: 6px;
		align-items: baseline;
		padding: 4px 10px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 9999px;
		background: rgba(0, 0, 0, 0.22);
		font-size: 11px;
	}

	.piano__hud-item i {
		font-style: normal;
		color: rgba(255, 255, 255, 0.45);
	}

	.piano__hud-item b {
		font-size: 13px;
		color: rgb(var(--piano-soft-rgb) / 0.98);
	}

	/* 连击上双之后给它一点光 */
	.piano__hud-item.is-hot b {
		color: #fff;
		text-shadow: 0 0 12px var(--piano-glow);
	}

	.piano__hud-mode {
		font-size: 10px;
		color: rgba(255, 255, 255, 0.4);
	}

	.piano__hud .piano__btn {
		margin-left: auto;
	}

	/* 判定提示：在琴床之上弹一下就散 */
	.piano__judge {
		position: absolute;
		left: 50%;
		bottom: 34%;
		z-index: 5;
		padding: 4px 14px;
		border-radius: 9999px;
		background: rgba(0, 0, 0, 0.55);
		font-size: 18px;
		font-weight: 700;
		letter-spacing: 0.08em;
		color: #fff;
		transform: translateX(-50%);
		pointer-events: none;
		animation: judge-pop 0.64s cubic-bezier(0.22, 0.68, 0.32, 1) forwards;
	}

	/* 分档配色与 GRADE_COLOR 同一套：完美金、好青、差灰、错音红、漏暗 */
	.piano__judge.is-perfect {
		font-size: 21px;
		color: #ffe6b8;
		text-shadow: 0 0 18px var(--piano-glow);
	}

	.piano__judge.is-good {
		color: #d9f2ff;
	}

	.piano__judge.is-ok {
		color: #cfc8ba;
	}

	.piano__judge.is-wrong {
		color: #ff9b8a;
	}

	.piano__judge.is-miss {
		color: #8d867e;
	}

	.piano__judge.is-broken {
		color: #ffb27a;
	}

	@keyframes judge-pop {
		0% {
			opacity: 0;
			transform: translate(-50%, 10px) scale(0.82);
		}
		25% {
			opacity: 1;
			transform: translate(-50%, 0) scale(1.06);
		}
		70% {
			opacity: 1;
			transform: translate(-50%, -6px) scale(1);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -22px) scale(0.98);
		}
	}

	/* 开局准备卡：横着放，好待在瀑布区里不压住琴键（点一下取消） */
	.piano__ready {
		position: absolute;
		left: 50%;
		top: 3%;
		z-index: 6;
		display: flex;
		flex-direction: row;
		gap: 14px;
		align-items: center;
		padding: 10px 18px;
		border: 1px solid rgb(var(--piano-rgb) / 0.35);
		border-radius: 16px;
		background: rgba(12, 8, 5, 0.86);
		backdrop-filter: blur(10px);
		color: rgba(255, 255, 255, 0.9);
		transform: translateX(-50%);
		cursor: pointer;
		animation: ready-in 0.32s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	.piano__ready-count {
		font-size: clamp(30px, 4.6vh, 42px);
		font-weight: 800;
		line-height: 1;
		color: #fff;
		text-shadow: 0 0 30px var(--piano-glow);
		animation: count-pop 0.8s ease-out;
	}

	.piano__ready-body {
		display: flex;
		flex-direction: column;
		gap: 3px;
		align-items: flex-start;
		text-align: left;
	}

	.piano__ready-title {
		font-size: 14px;
		font-weight: 700;
		color: rgb(var(--piano-soft-rgb) / 0.98);
	}

	.piano__ready-meta,
	.piano__ready-tip {
		font-size: 10px;
		color: rgba(255, 255, 255, 0.42);
	}

	/* 要用的键：准备好手的位置比知道曲名更实用 */
	.piano__ready-keys {
		display: inline-flex;
		gap: 8px;
		align-items: baseline;
		margin: 2px 0;
		padding: 4px 10px;
		border-radius: 9px;
		background: rgb(var(--piano-soft-rgb) / 0.1);
	}

	.piano__ready-keys i {
		font-style: normal;
		font-size: 11px;
		color: rgba(255, 255, 255, 0.55);
	}

	.piano__ready-keys b {
		font-size: 14px;
		font-weight: 800;
		letter-spacing: 0.1em;
		color: rgb(255 231 194 / 0.98);
		text-shadow: 0 0 14px var(--piano-glow);
	}

	@keyframes ready-in {
		from {
			opacity: 0;
			transform: translate(-50%, -10px) scale(0.96);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0) scale(1);
		}
	}

	/* 连击：数字当主角。每涨一次 {#key} 会重建元素，动画于是重播 */
	.piano__combo {
		position: absolute;
		left: 50%;
		bottom: 42%;
		z-index: 4;
		display: flex;
		flex-direction: column;
		align-items: center;
		line-height: 1;
		transform: translateX(-50%);
		pointer-events: none;
		animation: combo-pop 0.28s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	.piano__combo b {
		font-size: clamp(30px, 5vh, 44px);
		font-weight: 800;
		color: rgba(255, 255, 255, 0.95);
		text-shadow: 0 0 22px var(--piano-glow);
	}

	.piano__combo i {
		margin-top: 2px;
		font-style: normal;
		font-size: 11px;
		letter-spacing: 0.3em;
		color: rgb(var(--piano-soft-rgb) / 0.7);
	}

	.piano__combo.is-hot b {
		color: #fff;
		text-shadow:
			0 0 26px var(--piano-glow),
			0 0 60px var(--piano-accent-soft);
	}

	.piano__combo.is-fire b {
		animation: combo-fire 0.9s ease-in-out infinite alternate;
	}

	@keyframes combo-pop {
		0% {
			opacity: 0.4;
			transform: translateX(-50%) scale(0.82);
		}
		60% {
			transform: translateX(-50%) scale(1.12);
		}
		100% {
			opacity: 1;
			transform: translateX(-50%) scale(1);
		}
	}

	@keyframes combo-fire {
		from {
			filter: brightness(1);
		}
		to {
			filter: brightness(1.35) saturate(1.15);
		}
	}

	/* 判定线上的一闪：命中留金痕，漏音留灰痕 */
	.piano__traces {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 0;
	}

	.piano__trace {
		position: absolute;
		bottom: -48px;
		width: 12px;
		height: 48px;
		margin-left: -6px;
		border-radius: 6px;
		background: linear-gradient(0deg, var(--piano-glow), transparent);
		opacity: 0.85;
		pointer-events: none;
		animation: trace-out 0.5s ease-out forwards;
	}

	.piano__trace.is-good {
		background: linear-gradient(0deg, #7fd2e8, transparent);
	}

	.piano__trace.is-ok {
		background: linear-gradient(0deg, #cfc8ba, transparent);
		opacity: 0.6;
	}

	.piano__trace.is-wrong {
		background: linear-gradient(0deg, #ff9b8a, transparent);
		animation: trace-shake 0.4s ease-out forwards;
	}

	.piano__trace.is-miss {
		background: linear-gradient(0deg, #8d867e, transparent);
		opacity: 0.5;
	}

	@keyframes trace-out {
		0% {
			opacity: 0.95;
			transform: scaleY(0.5);
		}
		100% {
			opacity: 0;
			transform: scaleY(1.4);
		}
	}

	@keyframes trace-shake {
		0% {
			opacity: 0.95;
			transform: translateX(-3px);
		}
		35% {
			transform: translateX(3px);
		}
		100% {
			opacity: 0;
			transform: translateX(0);
		}
	}

	@keyframes count-pop {
		0% {
			opacity: 0;
			transform: translateX(-50%) scale(0.5);
		}
		35% {
			opacity: 1;
			transform: translateX(-50%) scale(1.15);
		}
		100% {
			opacity: 0.85;
			transform: translateX(-50%) scale(1);
		}
	}

	/* ── 结算浮层：评级先揭示、分数滚动，再给分项与最佳 ── */
	.piano__result {
		position: fixed;
		inset: 0;
		z-index: 210;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 20px;
	}

	.piano__result-scrim {
		position: absolute;
		inset: 0;
		border: 0;
		background: rgba(8, 5, 3, 0.62);
		backdrop-filter: blur(6px);
		cursor: pointer;
		animation: result-fade 0.28s ease-out;
	}

	.piano__result-panel {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 10px;
		align-items: center;
		width: min(92vw, 420px);
		padding: 26px 26px 22px;
		border: 1px solid rgb(var(--piano-rgb) / 0.4);
		border-radius: 20px;
		background: linear-gradient(160deg, rgba(32, 21, 12, 0.98), rgba(14, 9, 5, 0.99));
		box-shadow:
			0 40px 90px -40px rgba(0, 0, 0, 0.95),
			inset 0 0 60px -20px var(--piano-accent-soft);
		animation: result-in 0.42s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	/* 评级：从小放大带一点旋转，S 级再套一层呼吸的光 */
	.piano__result-rank {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 84px;
		height: 84px;
		border: 2px solid rgb(var(--piano-rgb) / 0.55);
		border-radius: 50%;
		background: radial-gradient(
			circle at 50% 30%,
			rgb(var(--piano-soft-rgb) / 0.22),
			transparent 68%
		);
		font-size: 44px;
		font-weight: 800;
		line-height: 1;
		color: rgb(var(--piano-soft-rgb) / 0.95);
		animation: rank-reveal 0.62s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	.piano__result-rank.is-a {
		border-color: rgb(var(--piano-rgb) / 0.75);
		color: #ffe6b8;
	}

	.piano__result-rank.is-s {
		border-color: #fff;
		color: #fff;
		box-shadow: 0 0 40px var(--piano-glow);
		animation:
			rank-reveal 0.62s cubic-bezier(0.22, 0.68, 0.32, 1),
			rank-shine 1.6s ease-in-out 0.5s infinite alternate;
	}

	@keyframes rank-reveal {
		0% {
			opacity: 0;
			transform: scale(0.4) rotate(-12deg);
		}
		62% {
			opacity: 1;
			transform: scale(1.12) rotate(3deg);
		}
		100% {
			transform: scale(1) rotate(0deg);
		}
	}

	@keyframes rank-shine {
		from {
			box-shadow: 0 0 34px var(--piano-glow);
		}
		to {
			box-shadow:
				0 0 54px var(--piano-glow),
				0 0 110px -6px var(--piano-accent-soft);
		}
	}

	.piano__result-title {
		font-size: 17px;
		font-weight: 700;
		color: rgb(var(--piano-soft-rgb) / 0.98);
	}

	.piano__result-meta {
		font-size: 11px;
		color: rgba(255, 255, 255, 0.45);
	}

	/* 分数：滚到目标值，等宽数字免得过程中左右跳 */
	.piano__result-score {
		display: flex;
		gap: 6px;
		align-items: baseline;
		margin: 2px 0;
	}

	.piano__result-score b {
		font-size: 40px;
		font-weight: 800;
		line-height: 1;
		color: #fff;
		font-variant-numeric: tabular-nums;
		text-shadow: 0 0 26px var(--piano-glow);
	}

	.piano__result-score i {
		font-style: normal;
		font-size: 13px;
		color: rgba(255, 255, 255, 0.4);
	}

	.piano__result-facts {
		display: flex;
		gap: 18px;
		margin-top: 2px;
	}

	.piano__result-facts span {
		display: flex;
		flex-direction: column;
		gap: 2px;
		align-items: center;
	}

	.piano__result-facts i {
		font-style: normal;
		font-size: 10px;
		color: rgba(255, 255, 255, 0.4);
	}

	.piano__result-facts b {
		font-size: 14px;
		color: rgb(var(--piano-soft-rgb) / 0.95);
	}

	/* 分项：一眼看出这一局强在哪、漏在哪 */
	.piano__result-bars {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 100%;
		margin: 6px 0 2px;
		padding: 0;
		list-style: none;
	}

	.piano__result-bars li {
		display: grid;
		grid-template-columns: 34px 1fr 34px;
		gap: 8px;
		align-items: center;
		font-size: 11px;
	}

	.piano__result-bars li.is-zero {
		opacity: 0.4;
	}

	.piano__result-bars i {
		font-style: normal;
		color: rgba(255, 255, 255, 0.5);
	}

	.piano__result-bars em {
		font-style: normal;
		text-align: right;
		color: rgba(255, 255, 255, 0.75);
		font-variant-numeric: tabular-nums;
	}

	.piano__result-track {
		position: relative;
		height: 6px;
		overflow: hidden;
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.07);
	}

	.piano__result-track b {
		display: block;
		height: 100%;
		border-radius: inherit;
		transition: width 0.5s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	.piano__result-actions {
		display: flex;
		gap: 8px;
		margin-top: 8px;
	}

	@keyframes result-fade {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes result-in {
		from {
			opacity: 0;
			transform: translateY(16px) scale(0.96);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.piano__result,
		.piano__result-scrim,
		.piano__result-panel,
		.piano__result-rank,
		.piano__result-rank.is-s,
		.piano__combo,
		.piano__combo.is-fire b,
		.piano__trace,
		.piano__ready,
		.piano__ready-count {
			animation: none;
		}
	}

	.piano__hud-detail {
		font-size: 11px;
		color: rgba(255, 255, 255, 0.52);
	}

	.piano__hud-best {
		padding: 4px 10px;
		border: 1px dashed rgb(var(--piano-rgb) / 0.4);
		border-radius: 9999px;
		font-size: 11px;
		color: rgb(var(--piano-soft-rgb) / 0.9);
	}

	.piano__hud-actions {
		display: flex;
		gap: 8px;
		margin-left: auto;
	}

	.piano__record {
		margin-left: 6px;
		padding: 1px 7px;
		border-radius: 9999px;
		background: linear-gradient(140deg, var(--piano-beam), var(--piano-accent-2));
		color: #2b1a0a;
		font-size: 10px;
		font-style: normal;
		font-weight: 700;
	}

	/* ── 判定提示：整列定位，单条只负责自己冒一下 ── */
	.piano__judges {
		position: absolute;
		left: 50%;
		bottom: 30%;
		z-index: 5;
		display: flex;
		flex-direction: column;
		gap: 4px;
		align-items: center;
		transform: translateX(-50%);
		pointer-events: none;
	}

	.piano__judge {
		position: static;
		transform: none;
	}

	@keyframes judge-pop {
		0% {
			opacity: 0;
			transform: translateY(10px) scale(0.82);
		}
		25% {
			opacity: 1;
			transform: translateY(0) scale(1.06);
		}
		70% {
			opacity: 1;
			transform: translateY(-6px) scale(1);
		}
		100% {
			opacity: 0;
			transform: translateY(-22px) scale(0.98);
		}
	}

	/* ── 连击里程碑 ── */
	.piano__milestone {
		position: absolute;
		left: 50%;
		top: 26%;
		z-index: 6;
		font-size: clamp(20px, 3.4vh, 30px);
		font-weight: 800;
		letter-spacing: 0.06em;
		color: #fff;
		text-shadow: 0 0 26px var(--piano-glow);
		transform: translateX(-50%);
		pointer-events: none;
		animation: milestone-pop 0.9s cubic-bezier(0.22, 0.68, 0.32, 1) forwards;
	}

	@keyframes milestone-pop {
		0% {
			opacity: 0;
			transform: translate(-50%, 10px) scale(0.8);
		}
		30% {
			opacity: 1;
			transform: translate(-50%, 0) scale(1.08);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -18px) scale(1);
		}
	}

	/* ── 倒计时（按钮：点一下取消） ── */
	.piano__countdown {
		display: flex;
		flex-direction: column;
		gap: 6px;
		align-items: center;
		padding: 8px 18px;
		border: none;
		background: none;
		cursor: pointer;
		pointer-events: auto;
	}

	.piano__countdown-tip {
		font-size: 11px;
		font-weight: 500;
		letter-spacing: 0.08em;
		color: rgba(255, 255, 255, 0.45);
	}

	/* ── 曲库难度星 ── */
	/* 难度星文本只在筛选按钮里用，卡片上换成了三段小条（见 .piano__song-diff） */

	/* ── 漏掉的音：在琴键上闪一下红圈 ── */
	.piano__key.is-miss::before {
		content: "";
		position: absolute;
		inset: 2px;
		border: 2px solid rgba(255, 110, 90, 0.95);
		border-radius: 6px;
		pointer-events: none;
		animation: miss-flash 0.46s ease-out;
	}

	@keyframes miss-flash {
		0% {
			opacity: 1;
			box-shadow: 0 0 18px rgba(255, 110, 90, 0.8);
		}
		100% {
			opacity: 0;
			box-shadow: 0 0 0 rgba(255, 110, 90, 0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.piano__judge,
		.piano__countdown,
		.piano__milestone,
		.piano__key.is-miss::before {
			animation: none;
		}
	}

	/* ── 嵌进可视化页时的精简外观：只留舞台与琴键 ──
	   标题、状态、录音条、音名条、88 键概览与图例都收起来，
	   尺寸也压矮一档，好塞进底部抽屉里。 */
	.piano--compact {
		max-width: none;
		gap: 10px;
	}

	.piano--compact > header,
	.piano--compact > .piano__rec,
	.piano--compact > .piano__readout,
	.piano--compact > .piano__overview,
	.piano--compact > .piano__legend {
		display: none;
	}

	.piano--compact .piano__rain-area {
		height: clamp(64px, 11vh, 116px);
	}

	.piano--compact .piano__keys {
		height: clamp(104px, 17vh, 158px);
	}

	.piano--compact .piano__key-note {
		display: none;
	}

	.piano--compact .piano__key-label {
		bottom: 5px;
		font-size: 9px;
	}
</style>
