import * as THREE from "three";

export interface AudioData {
	bass: number;
	mid: number;
	treble: number;
	energy: number;
	subBass: number;
	lowMid: number;
	highMid: number;
	presence: number;
	brilliance: number;
	air: number;
	warmth: number;
	brightness: number;
	sharpness: number;
	smoothness: number;
	density: number;
	spectralCentroid: number;
}

interface Ripple {
	pos: THREE.Vector2;
	time: number;
	strength: number;
	isActive: number;
	rippleType: number;
}

export interface AudioAnalyzerEvents {
	onRipple?: (x: number, z: number, strength: number, isWhite: boolean) => void;
	onMeteor?: (strength: number) => void;
	onBeat?: (strength: number) => void;
}

// ── Shared singleton audio graph ─────────────────────────────────────────
// `createMediaElementSource()` can only be called ONCE per HTMLMediaElement
// (the browser throws InvalidStateError on subsequent calls, and the binding
// is irreversible). The audio element's output is permanently rerouted
// through this AudioContext, so closing the context would silence it forever.
//
// Therefore the AudioContext + MediaElementSourceNode + GainNode MUST be a
// singleton that lives as long as the shared `#firefly-music-audio` element
// (i.e. for the lifetime of the page, since MusicManager is in the Swup
// outside-container and is never torn down).
//
// Each AudioAnalyzer instance only creates its own AnalyserNode tapped off
// the shared gainNode — that per-instance analyser is safe to disconnect.
interface SharedAudioGraph {
	audioCtx: AudioContext;
	/** 媒体元素源：可能比总线晚接入（键盘钢琴先挂上来时还没有它） */
	source: MediaElementAudioSourceNode | null;
	gainNode: GainNode;
}

const SHARED_GRAPH_KEY = "__fireflyAudioGraph";

/**
 * 共享总线：AudioContext + 一个直通 destination 的 GainNode。
 * 它不依赖任何媒体元素，所以键盘钢琴可以先把声音接到总线上，
 * 音乐播放器之后再把自己的 MediaElementSource 也接进同一个 gainNode。
 */
function getSharedBus(): SharedAudioGraph | null {
	const w = window as unknown as Record<string, unknown>;
	const existing = w[SHARED_GRAPH_KEY] as SharedAudioGraph | undefined;
	if (existing) {
		// 不在无用户手势时调用 resume()——会被浏览器拒绝并打印
		// "AudioContext was not allowed to start" 警告。统一由组件在
		// 用户首次交互（点击）时恢复。
		return existing;
	}

	const AC: typeof AudioContext =
		window.AudioContext ||
		(window as unknown as { webkitAudioContext: typeof AudioContext })
			.webkitAudioContext;

	try {
		const audioCtx = new AC();
		const gainNode = audioCtx.createGain();
		gainNode.gain.value = 1;
		gainNode.connect(audioCtx.destination);
		const graph: SharedAudioGraph = { audioCtx, source: null, gainNode };
		w[SHARED_GRAPH_KEY] = graph;
		return graph;
	} catch (e) {
		console.warn("AudioAnalyzer: Failed to create shared audio bus", e);
		return null;
	}
}

/**
 * 外部音源的接入点（目前是键盘钢琴）：
 * 把声音接到 `input` 上，就会和音乐播放器同走一条总线 ——
 * 既出扬声器，也被各实例的 AnalyserNode 分析到，3D 地形于是跟着现场弹奏动。
 */
export function getVisualizerBus(): {
	ctx: AudioContext;
	input: GainNode;
} | null {
	const bus = getSharedBus();
	if (!bus) return null;
	return { ctx: bus.audioCtx, input: bus.gainNode };
}

function getSharedAudioGraph(
	audioEl: HTMLAudioElement,
): SharedAudioGraph | null {
	const bus = getSharedBus();
	if (!bus) return null;
	if (bus.source) return bus;

	try {
		bus.source = bus.audioCtx.createMediaElementSource(audioEl);
		bus.source.connect(bus.gainNode);
		return bus;
	} catch (e) {
		console.warn(
			"AudioAnalyzer: Failed to route audio element into shared bus",
			e,
		);
		return null;
	}
}

export class AudioAnalyzer {
	public audioCtx: AudioContext | null = null;
	/**
	 * 外部音源（键盘钢琴）是否正在工作：由可视化页的键盘抽屉开关。
	 * 打开时即使播放器暂停，也继续读频谱。
	 */
	public externalActive = false;
	private analyser: AnalyserNode | null = null;
	private audioElement: HTMLAudioElement | null = null;
	private dataArray = new Uint8Array(512);
	private prevData: number[] = new Array(512).fill(0);
	private prevBrightness = 0;
	private connected = false;
	private events: AudioAnalyzerEvents = {};

	private smoothedData: AudioData = {
		bass: 0,
		mid: 0,
		treble: 0,
		energy: 0,
		subBass: 0,
		lowMid: 0,
		highMid: 0,
		presence: 0,
		brilliance: 0,
		air: 0,
		warmth: 0,
		brightness: 0,
		sharpness: 0,
		smoothness: 0,
		density: 0,
		spectralCentroid: 0,
	};

	private beatCooldown = 0;
	private beatHistory: number[] = new Array(40).fill(0);
	private beatHistoryIndex = 0;
	private meteorCooldown = 0;

	setEvents(events: AudioAnalyzerEvents): void {
		this.events = events;
	}

	connect(audioEl: HTMLAudioElement): void {
		if (this.connected && this.audioElement === audioEl) return;
		this.audioElement = audioEl;

		// Reuse the shared singleton audio graph. This is MANDATORY because:
		//  1. `createMediaElementSource()` is one-shot per audio element —
		//     calling it again on a second visit throws InvalidStateError.
		//  2. Closing the AudioContext would permanently silence the shared
		//     audio element (the element's output is rerouted through the AC
		//     and cannot be un-rerouted).
		const graph = getSharedAudioGraph(audioEl);
		if (!graph) return;

		this.audioCtx = graph.audioCtx;

		// 注意：此处不主动 resume()。页面加载时无用户手势，resume() 会被
		// 浏览器拒绝（Chrome/Edge 打印 "AudioContext was not allowed to
		// start" 警告）。由 MusicVisualizer 在用户首次点击时统一恢复。

		// Per-instance analyser tapped off the shared gainNode. Multiple
		// analysers can tap the same gainNode without interfering with each
		// other or with the audio output path.
		this.analyser = this.audioCtx.createAnalyser();
		this.analyser.fftSize = 1024;
		this.analyser.smoothingTimeConstant = 0.8;
		graph.gainNode.connect(this.analyser);

		this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
		this.connected = true;
	}

	disconnect(): void {
		// IMPORTANT: only tear down the per-instance analyser.
		// The shared audioCtx / source / gainNode are owned by the singleton
		// graph (window.__fireflyAudioGraph) and MUST stay alive — otherwise
		// the shared `#firefly-music-audio` element would be silenced forever
		// and the sidebar MusicPlayer would stop producing sound after the
		// user navigates away from /music/.
		if (this.analyser) {
			try {
				this.analyser.disconnect();
			} catch {
				/* already disconnected */
			}
			this.analyser = null;
		}
		// Null out local references but do NOT close audioCtx and do NOT
		// disconnect source / gainNode.
		this.audioCtx = null;
		this.audioElement = null;
		this.connected = false;
	}

	isConnected(): boolean {
		return this.connected;
	}

	resume(): void {
		if (this.audioCtx?.state === "suspended") {
			this.audioCtx.resume();
		}
	}

	update(_delta: number): AudioData {
		if (!this.analyser) {
			return { ...this.smoothedData };
		}

		// 外部音源（键盘钢琴）在响时，即使播放器暂停也要继续分析，
		// 否则"只弹琴不放歌"时地形一动不动。
		const isPlaying =
			this.externalActive ||
			(this.audioElement
				? !this.audioElement.paused && !this.audioElement.ended
				: false);

		let energySum = 0;
		let centroidNum = 0;
		let centroidDen = 0;
		let subBassSum = 0;
		let bassSum = 0;
		let lowMidSum = 0;
		let midSum = 0;
		let highMidSum = 0;
		let presenceSum = 0;
		let brillianceSum = 0;
		let airSum = 0;
		let jumpVolatilitySum = 0;
		let fluxPulse = 0;
		let fluxMeteor = 0;

		const binCount = this.dataArray.length;

		if (isPlaying) {
			this.analyser.getByteFrequencyData(this.dataArray);

			for (let i = 0; i < binCount; i++) {
				const val = this.dataArray[i] / 255;
				energySum += val;
				centroidNum += i * val;
				centroidDen += val;

				const prevVal = this.prevData[i] || 0;
				jumpVolatilitySum += Math.abs(val - prevVal);

				if (i >= 0 && i <= 16) {
					const diff = val - prevVal;
					if (diff > 0) fluxPulse += diff;
				}

				if (i >= 159 && i <= 174) {
					const diff = val - prevVal;
					if (diff > 0) fluxMeteor += diff;
				}

				this.prevData[i] = val;

				if (i <= 1) subBassSum += val;
				else if (i <= 3) bassSum += val;
				else if (i <= 7) lowMidSum += val;
				else if (i <= 18) midSum += val;
				else if (i <= 46) highMidSum += val;
				else if (i <= 93) presenceSum += val;
				else if (i <= 186) brillianceSum += val;
				else if (i <= 372) airSum += val;
			}

			this.detectBeats(fluxPulse, fluxMeteor);
		} else {
			for (let i = 0; i < binCount; i++) {
				this.dataArray[i] = Math.floor(this.dataArray[i] * 0.94);
				this.prevData[i] = 0;
			}
		}

		if (this.beatCooldown > 0) this.beatCooldown--;
		if (this.meteorCooldown > 0) this.meteorCooldown--;

		const energy = energySum / binCount;
		const subBass = subBassSum / 2;
		const bass = bassSum / 2;
		const lowMid = lowMidSum / 4;
		const mid = midSum / 11;
		const highMid = highMidSum / 28;
		const presence = presenceSum / 47;
		const brilliance = brillianceSum / 93;
		const air = airSum / 186;

		const oldBass = (subBassSum + bassSum + lowMidSum) / 8;
		const oldMid = (midSum + highMidSum) / 39;
		const oldTreble = (presenceSum + brillianceSum + airSum) / 326;

		const warmth =
			energySum > 0
				? (subBassSum + bassSum + lowMidSum + midSum) / energySum
				: 0;
		const brightness =
			energySum > 0 ? (presenceSum + brillianceSum + airSum) / energySum : 0;
		const sharpness = Math.max(0, brightness - this.prevBrightness) * 10;
		this.prevBrightness = brightness;

		const smoothnessVal = Math.max(0, 1 - (jumpVolatilitySum / binCount) * 2);

		const activeThreshold = energy * 1.5;
		let activeBands = 0;
		if (subBass > activeThreshold) activeBands++;
		if (bass > activeThreshold) activeBands++;
		if (lowMid > activeThreshold) activeBands++;
		if (mid > activeThreshold) activeBands++;
		if (highMid > activeThreshold) activeBands++;
		if (presence > activeThreshold) activeBands++;
		if (brilliance > activeThreshold) activeBands++;
		if (air > activeThreshold) activeBands++;
		const density = activeBands / 8;

		const spectralCentroid = centroidDen > 0 ? centroidNum / centroidDen : 0;

		const dt = isPlaying ? 0.15 : 0.05;

		this.smoothedData.bass += (oldBass - this.smoothedData.bass) * dt;
		this.smoothedData.mid += (oldMid - this.smoothedData.mid) * dt;
		this.smoothedData.treble += (oldTreble - this.smoothedData.treble) * dt;
		this.smoothedData.energy += (energy - this.smoothedData.energy) * dt;
		this.smoothedData.subBass += (subBass - this.smoothedData.subBass) * dt;
		this.smoothedData.lowMid += (lowMid - this.smoothedData.lowMid) * dt;
		this.smoothedData.highMid += (highMid - this.smoothedData.highMid) * dt;
		this.smoothedData.presence += (presence - this.smoothedData.presence) * dt;
		this.smoothedData.brilliance +=
			(brilliance - this.smoothedData.brilliance) * dt;
		this.smoothedData.air += (air - this.smoothedData.air) * dt;
		this.smoothedData.warmth += (warmth - this.smoothedData.warmth) * dt;
		this.smoothedData.brightness +=
			(brightness - this.smoothedData.brightness) * dt;
		this.smoothedData.sharpness +=
			(sharpness - this.smoothedData.sharpness) * dt;
		this.smoothedData.smoothness +=
			(smoothnessVal - this.smoothedData.smoothness) * dt;
		this.smoothedData.density += (density - this.smoothedData.density) * dt;
		this.smoothedData.spectralCentroid +=
			(spectralCentroid - this.smoothedData.spectralCentroid) * dt;

		return { ...this.smoothedData };
	}

	private detectBeats(fluxPulse: number, fluxMeteor: number) {
		const smoothedFlux = fluxPulse;
		this.beatHistory[this.beatHistoryIndex] = smoothedFlux;
		this.beatHistoryIndex =
			(this.beatHistoryIndex + 1) % this.beatHistory.length;

		let avgFlux = 0;
		for (let i = 0; i < this.beatHistory.length; i++)
			avgFlux += this.beatHistory[i];
		avgFlux /= this.beatHistory.length;

		let fluxVariance = 0;
		for (let i = 0; i < this.beatHistory.length; i++) {
			fluxVariance += (this.beatHistory[i] - avgFlux) ** 2;
		}
		fluxVariance /= this.beatHistory.length;
		const fluxStdDev = Math.sqrt(fluxVariance);

		const threshold = Math.max(0.05, avgFlux + fluxStdDev * 1.5);

		if (
			this.beatCooldown <= 0 &&
			smoothedFlux > threshold &&
			smoothedFlux > 0.02
		) {
			const strength = Math.min(smoothedFlux * 3, 4);
			const angle = Math.random() * Math.PI * 2;
			const dist = Math.random() * 20;
			const rx = Math.cos(angle) * dist;
			const rz = Math.sin(angle) * dist;
			this.events.onRipple?.(rx, rz, strength, false);
			this.events.onBeat?.(strength);
			this.beatCooldown = 20;
		}

		if (this.meteorCooldown <= 0 && fluxMeteor > 0.08) {
			const strength = Math.min(fluxMeteor * 2, 1);
			this.events.onMeteor?.(strength);
			this.meteorCooldown = 40 + Math.random() * 60;
		}
	}

	static getRipplesArray(): Ripple[] {
		return new Array(10).fill(null).map(() => ({
			pos: new THREE.Vector2(),
			time: -100,
			strength: 0,
			isActive: 0,
			rippleType: 0,
		}));
	}

	addClickRipple(x: number, z: number): void {
		this.events.onRipple?.(x, z, 1.5, false);
	}
}
