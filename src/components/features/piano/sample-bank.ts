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
	 * 取一个现在就能放的样本：只挑已解码的。
	 * 同层变调（代价 = 半音数）与换层不变调（代价 = LAYER_PENALTY × 层的距离）比小。
	 */
	pick(midi: number, layer: PianoLayer): SampleHit | null {
		if (!this.manifest) return null;
		const base = PIANO_LAYERS.indexOf(layer);
		let best: SampleHit | null = null;
		let bestCost = Number.POSITIVE_INFINITY;

		for (let i = 0; i < PIANO_LAYERS.length; i++) {
			const candidate = PIANO_LAYERS[i];
			const near = this.nearestIn(candidate, midi);
			if (near === null) continue;
			const buffer = this.buffers.get(this.keyOf(candidate, near));
			if (!buffer) continue;
			const shift = midi - near;
			const cost = Math.abs(shift) + LAYER_PENALTY * Math.abs(i - base);
			if (cost < bestCost) {
				bestCost = cost;
				best = { buffer, shift, layer: candidate, midi: near };
			}
		}
		return best;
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
			void this.decode(key).finally(() => {
				this.running -= 1;
				this.pump();
			});
		}
	}

	private async decode(key: string): Promise<void> {
		const ctx = this.ctx;
		const buffer = await this.fetchBuffer(key);
		if (!buffer || !ctx) return;
		try {
			const decoded = await ctx.decodeAudioData(buffer);
			this.buffers.set(key, decoded);
			this.onProgress?.(this.buffers.size, this.total);
		} catch {
			this.failed.add(key);
		}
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
		this.ctx = null;
		this.onProgress = null;
	}
}
