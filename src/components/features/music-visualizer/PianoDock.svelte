<script lang="ts">
/**
 * 可视化页的键盘抽屉。
 *
 * 点左下角按钮打开后，键盘会接到可视化页的那条共享音频总线上 ——
 * 于是现场弹奏既出声音，也被 3D 场景的 AnalyserNode 看见，
 * 地形的冷暖与涟漪跟着手指走，而不是跟着播放器走。
 *
 * 键盘组件是懒挂载的：不开抽屉就不会去拉那 200 多个采样文件。
 */
import Icon from "@/components/common/Icon.svelte";
import KeyboardPiano from "@/components/features/piano/KeyboardPiano.svelte";
import { type AudioAnalyzer, getVisualizerBus } from "./AudioAnalyzer";

let { audioAnalyzer }: { audioAnalyzer: AudioAnalyzer } = $props();

let open = $state(false);
let bus = $state<{ ctx: AudioContext; input: AudioNode } | null>(null);
let dockEl = $state<HTMLElement | null>(null);

/**
 * 抽屉打开时把自己的实际高度写进 `--mv-dock-h`，
 * 底部的播放条据此上移 —— 这样还能一边弹一边切歌、拖进度。
 * 高度是量出来的（琴键高度随视口变），不是写死的。
 */
$effect(() => {
	const root = document.documentElement;
	if (!open || !dockEl) {
		root.style.removeProperty("--mv-dock-h");
		return;
	}
	const el = dockEl;
	const apply = () =>
		root.style.setProperty("--mv-dock-h", `${el.offsetHeight}px`);
	apply();
	const observer = new ResizeObserver(apply);
	observer.observe(el);
	return () => {
		observer.disconnect();
		root.style.removeProperty("--mv-dock-h");
	};
});

function toggle(): void {
	if (open) {
		open = false;
		// 卸载键盘：它自己会断开与本总线的连接（但不会关掉共享的 AudioContext）
		bus = null;
		audioAnalyzer.externalActive = false;
		return;
	}
	const next = getVisualizerBus();
	bus = next;
	open = true;
	audioAnalyzer.externalActive = true;
	// 这次点击就是用户手势，正好用来恢复被浏览器挂起的 AudioContext
	if (next && next.ctx.state === "suspended") void next.ctx.resume();
	audioAnalyzer.resume();
}
</script>

{#if !open}
	<button
		type="button"
		class="piano-dock__toggle"
		onclick={toggle}
		title="用键盘弹，3D 地形会跟着动"
	>
		<Icon icon="material-symbols:piano" style="font-size: 17px" />
		<span>用键盘弹</span>
	</button>
{/if}

{#if open}
	<section class="piano-dock" bind:this={dockEl}>
		<header class="piano-dock__bar">
			<span class="piano-dock__title">现场弹奏 → 地形</span>
			<span class="piano-dock__hint">
				按 <b>Z X C V</b> 试试；键盘和你正在听的音乐走同一条音频总线，所以地形会跟着你的手指动
			</span>
			<button type="button" class="piano-dock__close" onclick={toggle}>收起键盘</button>
		</header>
		<div class="piano-dock__stage">
			<KeyboardPiano compact {bus} />
		</div>
	</section>
{/if}

<style>
	.piano-dock__toggle {
		position: fixed;
		/* 左下角：右下角是「回到顶部」浮动按钮和播放控制行的地盘，容易挤在一起 */
		left: clamp(20px, 3.5vw, 52px);
		bottom: clamp(20px, 4.5vh, 52px);
		z-index: 55;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 10px 18px;
		border: 1px solid rgba(232, 167, 101, 0.5);
		border-radius: 9999px;
		background: rgba(20, 14, 9, 0.86);
		color: rgba(245, 214, 173, 0.95);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		backdrop-filter: blur(10px);
		box-shadow: 0 18px 40px -22px rgba(0, 0, 0, 0.9);
		transition:
			background 0.2s ease,
			transform 0.2s ease;
	}

	.piano-dock__toggle:hover {
		background: rgba(42, 29, 18, 0.94);
		transform: translateY(-1px);
	}

	.piano-dock {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 60;
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-height: 64vh;
		overflow-y: auto;
		padding: 12px clamp(12px, 3vw, 40px) max(14px, env(safe-area-inset-bottom));
		border-top: 1px solid rgba(232, 167, 101, 0.28);
		background: linear-gradient(180deg, rgba(18, 12, 8, 0.94), rgba(10, 7, 4, 0.98));
		backdrop-filter: blur(16px);
		box-shadow: 0 -26px 60px -32px rgba(0, 0, 0, 0.95);
		animation: piano-dock-in 0.3s cubic-bezier(0.22, 0.68, 0.32, 1);
	}

	@keyframes piano-dock-in {
		from {
			transform: translateY(100%);
			opacity: 0.4;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	.piano-dock__bar {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		align-items: center;
	}

	.piano-dock__title {
		font-size: 13px;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: rgba(245, 214, 173, 0.95);
	}

	.piano-dock__hint {
		font-size: 11px;
		color: rgba(255, 255, 255, 0.5);
	}

	.piano-dock__hint b {
		color: rgba(245, 214, 173, 0.9);
	}

	.piano-dock__close {
		margin-left: auto;
		padding: 6px 14px;
		border: 1px solid rgba(255, 255, 255, 0.18);
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.06);
		color: rgba(255, 255, 255, 0.85);
		font-size: 12px;
		cursor: pointer;
		transition: background 0.2s ease;
	}

	.piano-dock__close:hover {
		background: rgba(255, 255, 255, 0.14);
	}

	@media (max-width: 768px) {
		.piano-dock__toggle {
			/* 手机上底部整条都是播放控制，挪到顶部右侧 */
			left: auto;
			right: clamp(16px, 3vw, 40px);
			bottom: auto;
			top: clamp(84px, 12vh, 120px);
		}

		.piano-dock__hint {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.piano-dock {
			animation: none;
		}
	}
</style>
