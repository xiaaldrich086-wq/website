/**
 * 录音与分享。
 *
 * 录下来的音存成「拍 + 音高 + 时长 + 力度」，于是回放能直接复用曲库那套
 * 前瞻式调度器与瀑布视觉 —— 录音和曲子对调度器来说只是同一件事的两种来源。
 * 另外负责把渲染结果编成 WAV，以及分享链接的编解码。
 */

import type { PianoEvent } from "@/data/piano-songs";

/** 分享链接的长度上限：太长就只提示导出 WAV */
const MAX_HASH = 6000;

export type RecordedNote = {
	/** 起始（拍） */
	at: number;
	/** 时长（拍） */
	dur: number;
	midi: number;
	/** 力度 0–1 */
	velocity: number;
};

export type Take = {
	notes: RecordedNote[];
	/** 录制时的速度，回放时按它还原节奏 */
	tempo: number;
};

/** 秒 → 拍：按录制时的速度换算，回放才不会跑拍 */
export const secondsToBeats = (seconds: number, tempo: number): number =>
	(seconds * tempo) / 60;

/** 一段录音有多长（拍） */
export function takeBeats(notes: RecordedNote[]): number {
	let end = 0;
	for (const note of notes) {
		end = Math.max(end, note.at + note.dur);
	}
	return end;
}

/** 转成调度器认识的事件 */
export function notesToEvents(notes: RecordedNote[]): PianoEvent[] {
	return notes.map((note) => ({
		at: note.at,
		dur: note.dur,
		midi: note.midi,
		velocity: note.velocity,
	}));
}

/** AudioBuffer → 16bit PCM 的 WAV Blob */
export function encodeWav(buffer: AudioBuffer): Blob {
	const channels = buffer.numberOfChannels;
	const frames = buffer.length;
	const blockAlign = channels * 2;
	const dataSize = frames * blockAlign;
	const out = new ArrayBuffer(44 + dataSize);
	const view = new DataView(out);

	const writeTag = (offset: number, tag: string): void => {
		for (let i = 0; i < tag.length; i++)
			view.setUint8(offset + i, tag.charCodeAt(i));
	};

	writeTag(0, "RIFF");
	view.setUint32(4, 36 + dataSize, true);
	writeTag(8, "WAVE");
	writeTag(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true); // PCM
	view.setUint16(22, channels, true);
	view.setUint32(24, buffer.sampleRate, true);
	view.setUint32(28, buffer.sampleRate * blockAlign, true);
	view.setUint16(32, blockAlign, true);
	view.setUint16(34, 16, true);
	writeTag(36, "data");
	view.setUint32(40, dataSize, true);

	const channelsData = Array.from({ length: channels }, (_, c) =>
		buffer.getChannelData(c),
	);
	let offset = 44;
	for (let i = 0; i < frames; i++) {
		for (let c = 0; c < channels; c++) {
			const sample = Math.max(-1, Math.min(1, channelsData[c][i]));
			view.setInt16(
				offset,
				sample < 0 ? sample * 0x8000 : sample * 0x7fff,
				true,
			);
			offset += 2;
		}
	}
	return new Blob([out], { type: "audio/wav" });
}

/** 分享载荷：只放数字，base64 之后塞进 URL 的 hash */
export function encodeTake(take: Take): string | null {
	const payload = {
		t: Math.round(take.tempo),
		n: take.notes.map((note) => [
			Number(note.at.toFixed(2)),
			note.midi,
			Number(note.dur.toFixed(2)),
			Number(note.velocity.toFixed(2)),
		]),
	};
	const base64 = btoa(JSON.stringify(payload))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
	if (base64.length > MAX_HASH) return null;
	return `#r=${base64}`;
}

/** 从 hash 里解出录音；解不出来返回 null */
export function decodeTake(hash: string): Take | null {
	const raw = hash.startsWith("#r=") ? hash.slice(3) : hash;
	if (!raw) return null;
	try {
		const base64 = raw.replace(/-/g, "+").replace(/_/g, "/");
		const payload = JSON.parse(atob(base64)) as {
			t?: number;
			n?: number[][];
		};
		if (!Array.isArray(payload.n)) return null;
		const notes: RecordedNote[] = [];
		for (const row of payload.n) {
			if (!Array.isArray(row) || row.length < 3) continue;
			const [at, midi, dur, velocity] = row;
			if (typeof at !== "number" || typeof midi !== "number") continue;
			notes.push({
				at,
				midi: Math.round(midi),
				dur: typeof dur === "number" && dur > 0 ? dur : 0.3,
				velocity:
					typeof velocity === "number"
						? Math.min(1, Math.max(0.1, velocity))
						: 0.7,
			});
		}
		if (notes.length === 0) return null;
		return { notes, tempo: payload.t && payload.t > 0 ? payload.t : 100 };
	} catch {
		return null;
	}
}
