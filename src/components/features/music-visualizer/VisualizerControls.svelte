<script lang="ts">
import Icon from "@components/common/Icon.svelte";
import { onDestroy, onMount, tick } from "svelte";

interface Track {
	name: string;
	artist: string;
	pic?: string;
}

const MODE_LABELS = ["列表循环", "单曲循环", "随机播放"];

let currentTrack: Track | null = $state(null);
let playlist: Track[] = $state([]);
let currentIndex = $state(0);
let isPlaying = $state(false);
let volume = $state(0.6);
let isMuted = $state(false);
let playMode = $state(0);
let currentTimeStr = $state("0:00");
let durationStr = $state("0:00");
let progress = $state(0);
let initialized = $state(false);
let rightPanelMode = $state<"tools" | "playlist">("tools");
let playlistListEl = $state<HTMLDivElement | null>(null);
let isDraggingProgress = $state(false);
let isDraggingVolume = $state(false);
let progressTrackHover = $state(false);
let modeHintPulse = $state(false);
let modeHintTimer: ReturnType<typeof setTimeout> | undefined;
// 搜索（结果为独立队列，点击即播，原歌单不动）
let searchKeyword = $state("");
let searching = $state(false);
let searchStatus = $state("");
// 状态语气：info 中性 / ok 命中 / warn 无结果或失败，供状态行上色
let searchTone = $state<"info" | "ok" | "warn">("info");
let searchInputEl = $state<HTMLInputElement | null>(null);
let isSearchMode = $state(false);

// Clip boundary (user units) for the accent-filled portion of the wave.
const volumePercent = $derived(Math.round((isMuted ? 0 : volume) * 100));

// 未加载（未初始化 / 无曲目）或未播放时，进度条不可拖拽
const progressDisabled = $derived(!initialized || !currentTrack || !isPlaying);

function getPercentFromPointerX(track: HTMLElement, clientX: number) {
	const rect = track.getBoundingClientRect();
	return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
}

function getPercentFromPointerY(track: HTMLElement, clientY: number) {
	const rect = track.getBoundingClientRect();
	return Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
}

// ── Progress (seek) — shared by desktop wave + mobile timeline ──
function seekFromEvent(track: HTMLElement, clientX: number) {
	const percent = getPercentFromPointerX(track, clientX);
	progress = percent * 100;
	window.__fireflyMusic?.seek(percent);
}

function onProgressPointerDown(e: PointerEvent) {
	const track = e.currentTarget as HTMLElement;
	track.setPointerCapture(e.pointerId);
	isDraggingProgress = true;
	seekFromEvent(track, e.clientX);
}

// 桌面进度条：未加载或未播放时不可拖拽
function onDesktopProgressPointerDown(e: PointerEvent) {
	if (progressDisabled) return;
	onProgressPointerDown(e);
}

function onProgressPointerMove(e: PointerEvent) {
	if (!isDraggingProgress) return;
	seekFromEvent(e.currentTarget as HTMLElement, e.clientX);
}

function onProgressPointerUp(e: PointerEvent) {
	if (!isDraggingProgress) return;
	isDraggingProgress = false;
	if (e.currentTarget instanceof HTMLElement) {
		try {
			e.currentTarget.releasePointerCapture(e.pointerId);
		} catch {
			/* already released */
		}
	}
}

// ── Volume (horizontal) — mobile bottom dock ──
function setVolumeFromX(track: HTMLElement, clientX: number) {
	const val = getPercentFromPointerX(track, clientX);
	volume = val;
	isMuted = false;
	window.__fireflyMusic?.setVolume(val);
}

function onVolumePointerDown(e: PointerEvent) {
	const track = e.currentTarget as HTMLElement;
	track.setPointerCapture(e.pointerId);
	isDraggingVolume = true;
	setVolumeFromX(track, e.clientX);
}

function onVolumePointerMove(e: PointerEvent) {
	if (!isDraggingVolume) return;
	setVolumeFromX(e.currentTarget as HTMLElement, e.clientX);
}

function onVolumePointerUp(e: PointerEvent) {
	if (!isDraggingVolume) return;
	isDraggingVolume = false;
	if (e.currentTarget instanceof HTMLElement) {
		try {
			e.currentTarget.releasePointerCapture(e.pointerId);
		} catch {
			/* already released */
		}
	}
}

// ── Volume (vertical) — desktop hover popover ──
function setVolumeFromY(track: HTMLElement, clientY: number) {
	const val = getPercentFromPointerY(track, clientY);
	volume = val;
	isMuted = false;
	window.__fireflyMusic?.setVolume(val);
}

function onVolumeVPointerDown(e: PointerEvent) {
	const track = e.currentTarget as HTMLElement;
	track.setPointerCapture(e.pointerId);
	isDraggingVolume = true;
	setVolumeFromY(track, e.clientY);
}

function onVolumeVPointerMove(e: PointerEvent) {
	if (!isDraggingVolume) return;
	setVolumeFromY(e.currentTarget as HTMLElement, e.clientY);
}

function onVolumeVPointerUp(e: PointerEvent) {
	if (!isDraggingVolume) return;
	isDraggingVolume = false;
	if (e.currentTarget instanceof HTMLElement) {
		try {
			e.currentTarget.releasePointerCapture(e.pointerId);
		} catch {
			/* already released */
		}
	}
}

function syncPlaylistScroll() {
	if (!playlistListEl || rightPanelMode !== "playlist") return;

	const activeItem = playlistListEl.querySelector<HTMLElement>(
		".music-visualizer__playlist-item--active",
	);
	activeItem?.scrollIntoView({
		block: "center",
		behavior: "smooth",
	});
}

function togglePlay() {
	window.__fireflyMusic?.togglePlay();
}

function playNext() {
	window.__fireflyMusic?.playNext();
}

function playPrev() {
	window.__fireflyMusic?.playPrev();
}

function cycleMode() {
	// cyclePlayMode emits `fm:mode` synchronously, so `playMode` is already the
	// new value by the time this returns — flash the hint for what it became.
	window.__fireflyMusic?.cyclePlayMode();
	flashModeHint();
}

function flashModeHint() {
	modeHintPulse = true;
	clearTimeout(modeHintTimer);
	modeHintTimer = setTimeout(() => {
		modeHintPulse = false;
	}, 1600);
}

function toggleMute() {
	window.__fireflyMusic?.toggleMute();
}

function playTrack(index: number) {
	window.__fireflyMusic?.playTrackByIndex(index);
}

function onPlaylistUpdated(e: CustomEvent) {
	const detail = e.detail ?? {};
	playlist = (detail.playlist as Track[]) || [];
	isSearchMode = !!detail.isSearch;
	setTimeout(syncPlaylistScroll, 0);
}

// 输入防抖：停止输入 SEARCH_DEBOUNCE_MS 后自动发起搜索；
// 回车 / 点击搜索按钮仍可立即触发，两者共用 doSearch
const SEARCH_DEBOUNCE_MS = 500;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

function onSearchInput() {
	clearTimeout(searchTimer);
	if (!searchKeyword.trim()) {
		// 清空输入 = 放弃搜索结果，回到原歌单
		if (isSearchMode) backToPlaylist();
		return;
	}
	searchTimer = setTimeout(() => doSearch(), SEARCH_DEBOUNCE_MS);
}

async function doSearch() {
	clearTimeout(searchTimer);
	const keyword = searchKeyword.trim();
	if (!keyword || searching) return;
	const mgr = window.__fireflyMusic;
	if (!mgr?.search) {
		searchStatus = "搜索不可用";
		searchTone = "warn";
		return;
	}
	searching = true;
	searchStatus = "搜索中…";
	searchTone = "info";
	try {
		const result = await mgr.search(keyword);
		if (!result?.ok) {
			searchStatus = "搜索失败，请稍后重试";
			searchTone = "warn";
		} else if (result.count === 0) {
			searchStatus = `没有找到与「${keyword}」相关的歌曲，换个关键词试试`;
			searchTone = "warn";
		} else {
			// 保留输入词，方便在结果基础上继续微调
			searchStatus = `找到 ${result.count} 首 · 点击即可播放`;
			searchTone = "ok";
		}
	} catch {
		searchStatus = "搜索失败，请稍后重试";
		searchTone = "warn";
	} finally {
		searching = false;
	}
}

// 清除输入：顺带退出搜索结果回到原歌单，焦点留在输入框便于继续输入
function clearSearchInput() {
	searchKeyword = "";
	searchStatus = "";
	searchTone = "info";
	if (isSearchMode) backToPlaylist();
	searchInputEl?.focus();
}

// 退出搜索，回到原歌单
function backToPlaylist() {
	window.__fireflyMusic?.clearSearch();
	searchStatus = "";
	searchKeyword = "";
}

function openPlaylist() {
	rightPanelMode = "playlist";
	setTimeout(syncPlaylistScroll, 0);
}

// 打开歌单面板并聚焦搜索框
async function openSearch() {
	rightPanelMode = "playlist";
	searchStatus = "";
	await tick();
	const input = document.querySelector<HTMLInputElement>(
		"#music-visualizer-playlist-panel .music-visualizer__search-input",
	);
	input?.focus();
}

function togglePlaylist() {
	rightPanelMode = rightPanelMode === "playlist" ? "tools" : "playlist";
	if (rightPanelMode === "playlist") {
		setTimeout(syncPlaylistScroll, 0);
	}
}

function syncState() {
	const mgr = window.__fireflyMusic;
	if (!mgr) return;
	const state = mgr.getState();
	currentTrack = state.track;
	playlist = state.playlist || [];
	// 关键：从其他页面（如悬浮坞）带着搜索结果进入本页时，
	// 需同步搜索态，否则列表是搜索结果却没有「返回歌单」入口
	isSearchMode = !!state.isSearchMode;
	searchKeyword = state.searchKeyword || "";
	currentIndex = state.currentIndex || 0;
	isPlaying = state.isPlaying;
	volume = state.volume;
	isMuted = state.isMuted;
	playMode = state.playMode;
	currentTimeStr = state.currentTimeStr;
	durationStr = state.durationStr;
	progress = state.progress;
	initialized = state.initialized;
	setTimeout(syncPlaylistScroll, 0);
}

function onInit() {
	syncState();
}

function onTrack(e: CustomEvent) {
	currentTrack = e.detail.track;
	currentIndex = e.detail.index;
	progress = 0;
	currentTimeStr = "0:00";
	durationStr = "0:00";
	setTimeout(syncPlaylistScroll, 0);
}

function onPlayState(e: CustomEvent) {
	isPlaying = e.detail.isPlaying;
}

function onTime(e: CustomEvent) {
	if (isDraggingProgress) return;
	currentTimeStr = e.detail.currentTimeStr;
	durationStr = e.detail.durationStr;
	progress = e.detail.progress;
}

function onVolume(e: CustomEvent) {
	if (isDraggingVolume) return;
	volume = e.detail.volume;
	isMuted = e.detail.isMuted;
}

function onMode(e: CustomEvent) {
	playMode = e.detail.playMode;
}

onMount(() => {
	const mgr = window.__fireflyMusic;
	if (mgr && !mgr.getState().initialized) {
		mgr.init();
	}

	setTimeout(syncState, 100);

	window.addEventListener("fm:init", onInit);
	window.addEventListener("fm:track", onTrack as EventListener);
	window.addEventListener("fm:play-state", onPlayState as EventListener);
	window.addEventListener("fm:time", onTime as EventListener);
	window.addEventListener("fm:volume", onVolume as EventListener);
	window.addEventListener("fm:mode", onMode as EventListener);
	window.addEventListener(
		"fm:queue-changed",
		onPlaylistUpdated as EventListener,
	);
});

onDestroy(() => {
	clearTimeout(modeHintTimer);
	clearTimeout(searchTimer);
	window.removeEventListener("fm:init", onInit);
	window.removeEventListener("fm:track", onTrack as EventListener);
	window.removeEventListener("fm:play-state", onPlayState as EventListener);
	window.removeEventListener("fm:time", onTime as EventListener);
	window.removeEventListener("fm:volume", onVolume as EventListener);
	window.removeEventListener("fm:mode", onMode as EventListener);
	window.removeEventListener(
		"fm:queue-changed",
		onPlaylistUpdated as EventListener,
	);
});
</script>

<div class="music-visualizer__side-panel" data-panel-mode={rightPanelMode}>
	<div class="music-visualizer__divider-meta" aria-label="当前曲目">
		<span class="music-visualizer__divider-title">
			{currentTrack?.name || "未播放"}
		</span>
		<span class="music-visualizer__divider-artist">
			{currentTrack?.artist || "—"}
		</span>
	</div>
	{#if rightPanelMode === "tools"}
		<section class="music-visualizer__card" aria-label="音乐播放器">
			<!-- 层 1 · 胶片旋转动效（点击跳转歌单） -->
			<button
				type="button"
				class="music-visualizer__record"
				class:music-visualizer__record--playing={isPlaying}
				class:music-visualizer__record--loading={!initialized}
				onclick={openPlaylist}
				title="查看歌单"
				aria-label="查看歌单"
				aria-controls="music-visualizer-playlist-panel"
			>
				<span class="music-visualizer__record-disc-shell" aria-hidden="true">
					<span class="music-visualizer__record-disc">
						<span class="music-visualizer__record-grooves"></span>
						<span class="music-visualizer__record-label">
							{#if currentTrack?.pic}
								<img
									class="music-visualizer__record-image"
									src={currentTrack.pic}
									alt=""
								/>
							{:else}
								<span class="music-visualizer__record-placeholder">
									<Icon icon="material-symbols:music-note-rounded" size="2xl" />
								</span>
							{/if}
						</span>
						<span class="music-visualizer__record-hole"></span>
						<span class="music-visualizer__record-shine"></span>
					</span>
				</span>
				<span class="music-visualizer__record-cover">
					{#if currentTrack?.pic}
						<img class="music-visualizer__record-cover-image" src={currentTrack.pic} alt="" />
					{:else}
						<span class="music-visualizer__record-cover-placeholder">
							<Icon icon="material-symbols:music-note-rounded" size="2xl" />
						</span>
					{/if}
				</span>
				<span class="music-visualizer__record-overlay" aria-hidden="true">
					<Icon icon="material-symbols:queue-music-rounded" size="2xl" />
					<span class="music-visualizer__record-overlay-text">歌单</span>
				</span>
			</button>

			<!-- 移动端保留：曲目标题（桌面隐藏） -->
			<div class="music-visualizer__mobile-track">
				<span class="music-visualizer__record-title">
					{currentTrack?.name || "未播放"}
				</span>
			</div>

			<!-- 层 2 · 进度条（桌面） -->
			<div class="music-visualizer__progress-block">
				<span class="music-visualizer__progress-time">{currentTimeStr}</span>
				<div
					class="music-visualizer__progress-track"
					class:is-hover={progressTrackHover}
					class:is-dragging={isDraggingProgress}
					class:is-disabled={progressDisabled}
					class:is-playing={isPlaying}
					style={`--mv-progress: ${progress}%`}
					onpointerdown={onDesktopProgressPointerDown}
					onpointermove={onProgressPointerMove}
					onpointerup={onProgressPointerUp}
					onpointercancel={onProgressPointerUp}
					onmouseenter={() => (progressTrackHover = true)}
					onmouseleave={() => (progressTrackHover = false)}
					role="slider"
					tabindex="0"
					aria-label="进度"
					aria-valuemin="0"
					aria-valuemax="100"
					aria-valuenow={Math.round(progress)}
					aria-disabled={progressDisabled}
				>
					<div class="music-visualizer__progress-rail">
						<div class="music-visualizer__progress-aurora"></div>
					</div>
					<div
						class="music-visualizer__progress-thumb"
						style={`left: ${progress}%`}
					></div>
				</div>
				<span class="music-visualizer__progress-time">{durationStr}</span>
			</div>

			<!-- 层 3 · 工具栏（桌面） -->
			<div class="music-visualizer__toolbar" aria-label="播放控制">
				<div class="music-visualizer__tool-wrap" role="group">
					<span
						class="music-visualizer__tool-hint"
						class:is-visible={modeHintPulse}
						aria-hidden="true"
					>
						{MODE_LABELS[playMode]}
					</span>
					<button
						type="button"
						class="music-visualizer__tool-btn"
						class:is-active={playMode !== 0}
						onclick={cycleMode}
						title={MODE_LABELS[playMode]}
						aria-label={MODE_LABELS[playMode]}
					>
						{#if playMode === 0}
							<Icon icon="material-symbols:repeat-rounded" size="lg" />
						{:else if playMode === 1}
							<Icon icon="material-symbols:repeat-one-rounded" size="lg" />
						{:else}
							<Icon icon="material-symbols:shuffle-rounded" size="lg" />
						{/if}
					</button>
				</div>

				<button
					type="button"
					class="music-visualizer__tool-btn"
					onclick={playPrev}
					title="上一首"
					aria-label="上一首"
				>
					<Icon icon="material-symbols:skip-previous-rounded" size="xl" />
				</button>

				<button
					type="button"
					class="music-visualizer__tool-btn music-visualizer__tool-btn--play"
					onclick={togglePlay}
					title={isPlaying ? "暂停" : "播放"}
					aria-label={isPlaying ? "暂停" : "播放"}
				>
					{#if isPlaying}
						<Icon icon="material-symbols:pause-rounded" size="2xl" />
					{:else}
						<Icon icon="material-symbols:play-arrow-rounded" size="2xl" />
					{/if}
				</button>

				<button
					type="button"
					class="music-visualizer__tool-btn"
					onclick={playNext}
					title="下一首"
					aria-label="下一首"
				>
					<Icon icon="material-symbols:skip-next-rounded" size="xl" />
				</button>

				<!-- 搜索：打开歌单面板并聚焦搜索框（移动端工具行里另有一个入口） -->
				<button
					type="button"
					class="music-visualizer__tool-btn"
					onclick={openSearch}
					title="搜索歌曲"
					aria-label="搜索歌曲"
					aria-controls="music-visualizer-playlist-panel"
				>
					<Icon icon="material-symbols:search-rounded" size="lg" />
				</button>

				<div
					class="music-visualizer__tool-wrap music-visualizer__volume-wrap"
					role="group"
				>
					<div
						class="music-visualizer__volume-pop"
						class:is-visible={isDraggingVolume}
					>
						<span class="music-visualizer__volume-value">{volumePercent}</span>
						<div
							class="music-visualizer__volume-vtrack"
							class:is-dragging={isDraggingVolume}
							onpointerdown={onVolumeVPointerDown}
							onpointermove={onVolumeVPointerMove}
							onpointerup={onVolumeVPointerUp}
							onpointercancel={onVolumeVPointerUp}
							role="slider"
							tabindex="0"
							aria-label="音量"
							aria-valuemin="0"
							aria-valuemax="100"
							aria-valuenow={volumePercent}
						>
							<div class="music-visualizer__volume-vrail"></div>
							<div
								class="music-visualizer__volume-vfill"
								style={`height: ${volumePercent}%`}
							></div>
							<div
								class="music-visualizer__volume-vthumb"
								style={`bottom: ${volumePercent}%`}
							></div>
						</div>
					</div>
					<button
						type="button"
						class="music-visualizer__tool-btn"
						onclick={toggleMute}
						title="音量"
						aria-label="音量"
					>
						{#if isMuted || volume === 0}
							<Icon icon="material-symbols:volume-off-rounded" size="lg" />
						{:else}
							<Icon icon="material-symbols:volume-up-rounded" size="lg" />
						{/if}
					</button>
				</div>
			</div>

			<!-- 移动端保留：紧凑工具行（桌面隐藏） -->
			<div class="music-visualizer__tool-row">
				<button
					type="button"
					class="music-visualizer__btn music-visualizer__btn--mobile-play"
					onclick={togglePlay}
					title={isPlaying ? "暂停" : "播放"}
					aria-label={isPlaying ? "暂停" : "播放"}
				>
					{#if isPlaying}
						<Icon icon="material-symbols:pause-rounded" size="lg" />
					{:else}
						<Icon icon="material-symbols:play-arrow-rounded" size="lg" />
					{/if}
				</button>

				<button
					type="button"
					class="music-visualizer__btn"
					onclick={cycleMode}
					title="播放模式"
					aria-label="播放模式"
				>
					{#if playMode === 0}
						<Icon icon="material-symbols:repeat-rounded" size="md" />
					{:else if playMode === 1}
						<Icon icon="material-symbols:repeat-one-rounded" size="md" />
					{:else}
						<Icon icon="material-symbols:shuffle-rounded" size="md" />
					{/if}
				</button>

				<button
					type="button"
					class="music-visualizer__btn"
					onclick={togglePlaylist}
					title="歌单"
					aria-label="歌单"
					aria-controls="music-visualizer-playlist-panel"
					aria-expanded={false}
				>
					<Icon icon="material-symbols:queue-music-rounded" size="md" />
				</button>

				<button
					type="button"
					class="music-visualizer__btn"
					onclick={openSearch}
					title="搜索"
					aria-label="搜索"
					aria-controls="music-visualizer-playlist-panel"
				>
					<Icon icon="material-symbols:search-rounded" size="md" />
				</button>

				<button
					type="button"
					class="music-visualizer__btn"
					onclick={toggleMute}
					title="音量"
					aria-label="音量"
				>
					{#if isMuted || volume === 0}
						<Icon icon="material-symbols:volume-off-rounded" size="md" />
					{:else}
						<Icon icon="material-symbols:volume-up-rounded" size="md" />
					{/if}
				</button>
			</div>
		</section>
	{:else}
		<aside
			id="music-visualizer-playlist-panel"
			class="music-visualizer__playlist-view"
			aria-label="歌单切换"
		>
			<div class="music-visualizer__playlist-stage">
				<div class="music-visualizer__playlist-timeline"></div>
				<div class="music-visualizer__playlist-header">
					<div>
						<div class="music-visualizer__playlist-kicker">
							{isSearchMode ? "SEARCH" : "PLAYLIST"}
						</div>
						<div class="music-visualizer__playlist-title">
							{isSearchMode
								? searchKeyword
									? `“${searchKeyword}”`
									: "搜索结果"
								: "歌单切换"}
						</div>
					</div>
					<div class="music-visualizer__playlist-count">{playlist.length}</div>
					{#if isSearchMode}
						<button
							type="button"
							class="music-visualizer__playlist-back-to-list"
							onclick={backToPlaylist}
							title="返回歌单"
							aria-label="返回歌单"
						>
							<Icon icon="material-symbols:arrow-back-rounded" size="sm" />
						</button>
					{/if}
					<button
						type="button"
						class="music-visualizer__playlist-back"
						onclick={togglePlaylist}
						title="返回播放器"
						aria-label="返回播放器"
						aria-controls="music-visualizer-playlist-panel"
						aria-expanded={rightPanelMode === "playlist"}
					>
						<Icon icon="material-symbols:close-rounded" size="md" />
					</button>
				</div>

				<!-- 搜索：结果作为独立队列，点击结果即播，原歌单不动 -->
				<div class="music-visualizer__playlist-search" role="search">
					<div class="music-visualizer__search-field">
						<span class="music-visualizer__search-icon" aria-hidden="true">
							<Icon icon="material-symbols:search-rounded" size="sm" />
						</span>
						<input
							bind:this={searchInputEl}
							class="music-visualizer__search-input"
							type="search"
							placeholder="搜索歌曲、歌手或专辑"
							aria-label="搜索歌曲、歌手或专辑"
							enterkeyhint="search"
							autocomplete="off"
							spellcheck="false"
							bind:value={searchKeyword}
							oninput={onSearchInput}
							onkeydown={(e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									doSearch();
								}
							}}
						/>
						{#if searchKeyword}
							<button
								type="button"
								class="music-visualizer__search-clear"
								onclick={clearSearchInput}
								title="清空"
								aria-label="清空搜索词"
							>
								<Icon icon="material-symbols:close-rounded" size="sm" />
							</button>
						{/if}
					</div>

					<button
						type="button"
						class="music-visualizer__search-btn"
						class:is-loading={searching}
						onclick={doSearch}
						disabled={searching}
						title="搜索"
						aria-label="搜索"
					>
						<Icon
							icon={searching
								? "material-symbols:sync-rounded"
								: "material-symbols:search-rounded"}
							size="sm"
						/>
					</button>
				</div>

				{#if searchStatus}
					<p
						class="music-visualizer__search-status"
						data-tone={searchTone}
						role="status"
						aria-live="polite"
					>
						{searchStatus}
					</p>
				{/if}

				<div
					bind:this={playlistListEl}
					class="music-visualizer__playlist-list"
					role="listbox"
					aria-label="当前歌单"
				>
					{#if playlist.length === 0}
						<div class="music-visualizer__playlist-empty">
							{isSearchMode
								? "没有找到相关歌曲，换个关键词试试"
								: "歌单加载中…"}
						</div>
					{:else}
						{#each playlist as track, i}
							<button
								type="button"
								class="music-visualizer__playlist-item"
								class:music-visualizer__playlist-item--active={i === currentIndex}
								onclick={() => playTrack(i)}
								role="option"
								aria-selected={i === currentIndex}
								title={`${track.name} - ${track.artist}`}
							>
								<div class="music-visualizer__playlist-cover">
									{#if track.pic}
										<img src={track.pic} alt="" loading="lazy" />
									{:else}
										<Icon icon="material-symbols:music-note-rounded" size="sm" />
									{/if}
								</div>
								<div class="music-visualizer__playlist-meta">
									<div class="music-visualizer__playlist-name">{track.name}</div>
									<div class="music-visualizer__playlist-artist">
										{track.artist}
									</div>
								</div>
								{#if i === currentIndex}
									<div class="music-visualizer__playlist-eq" aria-hidden="true">
										<span></span>
										<span></span>
										<span></span>
									</div>
								{/if}
							</button>
						{/each}
					{/if}
				</div>
			</div>
		</aside>
	{/if}
</div>

<!-- 移动端保留：底部播放控制条（桌面隐藏） -->
<div class="music-visualizer__bottom-dock" aria-label="播放控制">
	<div class="music-visualizer__bottom-dock-inner">
		<button
			type="button"
			class="music-visualizer__transport-btn"
			onclick={playPrev}
			title="上一首"
			aria-label="上一首"
		>
			<Icon icon="material-symbols:skip-previous-rounded" size="xl" />
		</button>

		<div class="music-visualizer__timeline-block">
			<span class="music-visualizer__time">{currentTimeStr}</span>
			<div
				class="music-visualizer__timeline-track"
				class:is-hover={progressTrackHover}
				class:is-dragging={isDraggingProgress}
				onpointerdown={onProgressPointerDown}
				onpointermove={onProgressPointerMove}
				onpointerup={onProgressPointerUp}
				onpointercancel={onProgressPointerUp}
				role="slider"
				tabindex="0"
				aria-label="进度"
				aria-valuemin="0"
				aria-valuemax="100"
				aria-valuenow={Math.round(progress)}
			>
				<div class="music-visualizer__timeline-rail"></div>
				<div
					class="music-visualizer__timeline-fill"
					style={`width: ${progress}%`}
				></div>
				<div
					class="music-visualizer__timeline-thumb"
					style={`left: ${progress}%`}
				></div>
			</div>
			<span class="music-visualizer__time">{durationStr}</span>
		</div>

		<button
			type="button"
			class="music-visualizer__transport-btn"
			onclick={playNext}
			title="下一首"
			aria-label="下一首"
		>
			<Icon icon="material-symbols:skip-next-rounded" size="xl" />
		</button>
	</div>
</div>
