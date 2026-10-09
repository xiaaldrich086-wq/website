/**
 * 采样钢琴音源（SplendidGrandPiano）。
 *
 * 素材是 AKAI 于 2000 年以公有领域形式释出的施坦威采样，由 sfzinstruments 整理成
 * 4 个力度层（PP / Mp / MF / FF）。这里只取了 C1–C7 用得到的部分，转成单声道 mp3
 * 放在 public/assets/piano/，清单见同目录 manifest.json。
 *
 * 模块只负责「找音、取音、缓存」三件事：
 * 1. 读清单，知道每一层实际有哪些音（原库是按八度取样，音与音之间最多差两个半音）；
 * 2. 要某个音时，优先用同层已缓存的邻近样本变速播放，其次换邻近力度层，尽量不变调；
 * 3. 后台按需下载解码，结果按 `层:音高` 缓存，解码失败的不再重试。
 */

export type PianoLayer = "pp" | "mp" | "mf" | "ff";

/** 由弱到强：力度选层与回退顺序都按这个数组 */
export const PIANO_LAYERS: PianoLayer[] = ["pp", "mp", "mf", "ff"];

const ASSET_BASE = "/assets/piano";
/** 后台同时下载+解码的数量 */
const MAX_PARALLEL = 4;
/** 换力度层的代价（单位：半音），用来在「同层变调」和「换层不变调」之间取舍 */
const LAYER_PENALTY = 1.5;

type Manifest = {
	credit?: string;
	layers: Partial<Record<PianoLayer, number[]>>;
};

export type SampleHit = {
	buffer: AudioBuffer;
	/** 需要升/降的半音数，播放时用 playbackRate 补回来 */
	shift: number;
	layer: PianoLayer;
	midi: number;
};

export class PianoSampleBank {
	private ctx: AudioContext | null = null;
	private manifest: Manifest | null = null;
	private buffers = new Map<string, AudioBuffer>();
	private failed = new Set<string>();
	/** 同一个样本可能被多处同时请求（预热 + 导出 + 预听），先记下在飞的请求避免重复下载 */
	private inflight = new Map<string, Promise<AudioBuffer | null>>();
	private queue: string[] = [];
	private queued = new Set<string>();
	private running = 0;
	private onProgress: ((loaded: number, total: number) => void) | null = null;

	/** 清单里所有层加起来的样本总数，用于显示进度 */
	private total = 0;

	get ready(): boolean {
		return this.manifest !== null;
	}

	get credit(): string {
		return this.manifest?.credit ?? "";
	}

	/** 已解码的样本数 */
	get loaded(): number {
		return this.buffers.size;
	}

	/** 样本总数（清单里声明的） */
	get totalCount(): number {
		return this.total;
	}

	/** 拉清单。只需要网络，不需要 AudioContext */
	async loadManifest(): Promise<boolean> {
		if (this.manifest) return true;
		try {
			const res = await fetch(`${ASSET_BASE}/manifest.json`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as Manifest;
			this.manifest = data;
			this.total = PIANO_LAYERS.reduce(
				(sum, layer) => sum + (data.layers[layer]?.length ?? 0),
				0,
			);
			return true;
		} catch {
			// 拿不到清单就整体退回合成音源，不影响弹奏
			this.manifest = null;
			return false;
		}
	}

	/** 绑定 AudioContext 并开始用 ctx 解码 */
	attach(
		ctx: AudioContext,
		onProgress?: (loaded: number, total: number) => void,
	): void {
		this.ctx = ctx;
		this.onProgress = onProgress ?? null;
		onProgress?.(this.buffers.size, this.total);
	}

	/** 力度 → 力度层：四层平均分段 */
	layerForVelocity(velocity: number): PianoLayer {
		if (velocity < 0.32) return "pp";
		if (velocity < 0.6) return "mp";
		if (velocity < 0.85) return "mf";
		return "ff";
	}

	/** 某一层里离 midi 最近的样本音高 */
	private nearestIn(layer: PianoLayer, midi: number): number | null {
		const list = this.manifest?.layers[layer];
		if (!list || list.length === 0) return null;
		let best = list[0];
		let bestDist = Math.abs(best - midi);
		for (const note of list) {
			const dist = Math.abs(note - midi);
			if (dist < bestDist) {
				best = note;
				bestDist = dist;
			}
		}
		return best;
	}

	private keyOf(layer: PianoLayer, midi: number): string {
		return `${layer}:${midi}`;
	}

	/** 这一层是否有这个音高（不是问有没有解码，是问库里有没有） */
	hasNote(layer: PianoLayer, midi: number): boolean {
		return this.manifest?.layers[layer]?.includes(midi) ?? false;
	}

	/**
	 * 选样本：同层变调（代价 = 半音数）与换层不变调（代价 = LAYER_PENALTY × 层的距离）比小。
	 * onlyCached 为真时只在已解码的样本里挑（按键路径），否则连没下载的也算（导出路径）。
	 */
	private best(
		midi: number,
		layer: PianoLayer,
		onlyCached: boolean,
	): {
		layer: PianoLayer;
		note: number;
		shift: number;
		buffer: AudioBuffer | null;
	} | null {
		if (!this.manifest) return null;
		const base = PIANO_LAYERS.indexOf(layer);
		let best: {
			layer: PianoLayer;
			note: number;
			shift: number;
			buffer: AudioBuffer | null;
			cost: number;
		} | null = null;

		for (let i = 0; i < PIANO_LAYERS.length; i++) {
			const candidate = PIANO_LAYERS[i];
			const near = this.nearestIn(candidate, midi);
			if (near === null) continue;
			const buffer = this.buffers.get(this.keyOf(candidate, near)) ?? null;
			if (onlyCached && !buffer) continue;
			const shift = midi - near;
			const cost = Math.abs(shift) + LAYER_PENALTY * Math.abs(i - base);
			if (!best || cost < best.cost) {
				best = { layer: candidate, note: near, shift, buffer, cost };
			}
		}
		return best;
	}

	/** 取一个现在就能放的样本（只挑已解码的） */
	pick(midi: number, layer: PianoLayer): SampleHit | null {
		const hit = this.best(midi, layer, true);
		if (!hit?.buffer) return null;
		return {
			buffer: hit.buffer,
			shift: hit.shift,
			layer: hit.layer,
			midi: hit.note,
		};
	}

	/**
	 * 取一个样本，没缓存就现在下载解码（导出、回放前补齐用）。
	 * 与按键路径不同：这里等得起，所以宁可多等一会儿也要拿到最合适的那一个。
	 */
	async ensure(midi: number, layer: PianoLayer): Promise<SampleHit | null> {
		const cached = this.pick(midi, layer);
		if (cached) return cached;
		const target = this.best(midi, layer, false);
		if (!target) return null;
		const buffer = await this.load(this.keyOf(target.layer, target.note));
		if (!buffer) return null;
		return {
			buffer,
			shift: target.shift,
			layer: target.layer,
			midi: target.note,
		};
	}

	/** 后台队列：把一批音排进下载队列（先到先得） */
	prefetch(targets: { midi: number; layer: PianoLayer }[]): void {
		for (const t of targets) {
			const key = this.keyOf(t.layer, t.midi);
			if (this.buffers.has(key) || this.queued.has(key) || this.failed.has(key))
				continue;
			if (!this.hasNote(t.layer, t.midi)) continue;
			this.queued.add(key);
			this.queue.push(key);
		}
		this.pump();
	}

	/** 插队：正在弹的音优先加载 */
	request(midi: number, layer: PianoLayer): void {
		const key = this.keyOf(layer, midi);
		if (this.buffers.has(key) || this.queued.has(key) || this.failed.has(key))
			return;
		if (!this.hasNote(layer, midi)) return;
		this.queued.add(key);
		this.queue.unshift(key);
		this.pump();
	}

	private pump(): void {
		while (this.running < MAX_PARALLEL && this.queue.length > 0) {
			const key = this.queue.shift();
			if (key === undefined) break;
			this.queued.delete(key);
			this.running += 1;
			void this.load(key).finally(() => {
				this.running -= 1;
				this.pump();
			});
		}
	}

	/**
	 * 下载并解码一个样本：命中缓存或已有在飞的请求就直接复用，
	 * 这样"预热队列"和"导出时现取"不会把同一个文件下两遍。
	 */
	private load(key: string): Promise<AudioBuffer | null> {
		const cached = this.buffers.get(key);
		if (cached) return Promise.resolve(cached);
		const running = this.inflight.get(key);
		if (running) return running;

		const task = (async (): Promise<AudioBuffer | null> => {
			const ctx = this.ctx;
			const raw = await this.fetchBuffer(key);
			if (!raw || !ctx) return null;
			try {
				const decoded = await ctx.decodeAudioData(raw);
				this.buffers.set(key, decoded);
				this.onProgress?.(this.buffers.size, this.total);
				return decoded;
			} catch {
				this.failed.add(key);
				return null;
			}
		})().finally(() => {
			this.inflight.delete(key);
		});

		this.inflight.set(key, task);
		return task;
	}

	private async fetchBuffer(key: string): Promise<ArrayBuffer | null> {
		const [layer, midi] = key.split(":");
		try {
			const res = await fetch(`${ASSET_BASE}/${layer}/${midi}.mp3`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.arrayBuffer();
		} catch {
			this.failed.add(key);
			return null;
		}
	}

	dispose(): void {
		this.queue = [];
		this.queued.clear();
		this.buffers.clear();
		this.failed.clear();
		this.inflight.clear();
		this.ctx = null;
		this.onProgress = null;
	}
}
