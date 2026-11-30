<script lang="ts">
import { onMount } from "svelte";

interface Settings {
	version: number;
	themeColor: {
		hue: number;
		defaultMode: "light" | "dark" | "system";
	};
	wallpaperMode: "banner" | "fullscreen" | "overlay" | "none";
	cardBorder: boolean;
	cardFollowTheme: boolean;
	updatedAt: string;
}

let settings = $state<Settings | null>(null);
let loading = $state(true);
let saving = $state(false);
let error = $state("");
let notice = $state("");

async function api(
	url: string,
	options: RequestInit = {},
): Promise<Record<string, unknown>> {
	const response = await fetch(url, options);
	const data = (await response.json().catch(() => ({}))) as Record<
		string,
		unknown
	>;
	if (!response.ok || data.ok === false) {
		throw new Error(
			typeof data.error === "string"
				? data.error
				: `请求失败（${response.status}）`,
		);
	}
	return data;
}

async function load(): Promise<void> {
	loading = true;
	error = "";
	try {
		const data = await api("/api/admin/settings/");
		settings = data.settings as Settings;
	} catch (err) {
		error = err instanceof Error ? err.message : "加载主题设置失败";
	} finally {
		loading = false;
	}
}

async function save(): Promise<void> {
	if (!settings) return;
	saving = true;
	error = "";
	notice = "";
	try {
		const data = await api("/api/admin/settings/", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				hue: settings.themeColor.hue,
				defaultMode: settings.themeColor.defaultMode,
				wallpaperMode: settings.wallpaperMode,
				cardBorder: settings.cardBorder,
				cardFollowTheme: settings.cardFollowTheme,
			}),
		});
		settings = data.settings as Settings;
		notice =
			data.rebuild === "triggered"
				? "已保存，并触发重新构建（约 1-2 分钟对所有访客生效）"
				: "已保存。开发环境刷新页面即可看到；生产环境需重新构建后生效。";
	} catch (err) {
		error = err instanceof Error ? err.message : "保存失败";
	} finally {
		saving = false;
	}
}

onMount(() => {
	void load();
});
</script>

<section>
	<div class="admin-head">
		<div>
			<h2 class="admin-title">主题</h2>
			<p class="admin-desc">
				保存后写入 src/config/site-settings.json，成为全站默认值；访客本地的旧覆盖会自动失效。
			</p>
		</div>
		<button class="btn btn-primary" onclick={() => void save()} disabled={saving || !settings}>
			{saving ? "保存中…" : "保存并生效"}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error">{error}</div>
	{/if}
	{#if notice}
		<div class="alert alert-success">{notice}</div>
	{/if}

	{#if loading}
		<div class="empty">加载中…</div>
	{:else if settings}
		<div class="admin-grid">
			<div class="admin-card">
				<h3 class="admin-card-title">主题色相</h3>
				<p class="admin-card-desc">
					0-360，冷色基底。250 为静谧蓝紫，40 为暖橙，165 为青绿。
				</p>

				<div
					style={`height:64px;border-radius:12px;margin-bottom:16px;background:linear-gradient(90deg, oklch(0.7 0.16 ${settings.themeColor.hue}), oklch(0.55 0.14 ${(settings.themeColor.hue + 40) % 360}));box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)`}
				></div>

				<input
					type="range"
					min="0"
					max="360"
					step="1"
					bind:value={settings.themeColor.hue}
					style="width:100%;accent-color:oklch(0.7 0.16 250)"
				/>
				<div class="row" style="margin-top: 10px">
					<input
						class="input"
						type="number"
						min="0"
						max="360"
						bind:value={settings.themeColor.hue}
						style="width:110px"
					/>
					<span class="hint">hue = {settings.themeColor.hue}</span>
				</div>
			</div>

			<div class="admin-card">
				<h3 class="admin-card-title">默认明暗模式</h3>
				<p class="admin-card-desc">首次访问（或版本更新后）使用的默认模式。</p>
				<select class="select" bind:value={settings.themeColor.defaultMode}>
					<option value="dark">暗色</option>
					<option value="light">亮色</option>
					<option value="system">跟随系统</option>
				</select>

				<h3 class="admin-card-title" style="margin-top: 20px">卡片风格</h3>
				<label class="checkbox-row" style="margin-top: 10px">
					<input type="checkbox" bind:checked={settings.cardBorder} />
					<span>启用卡片边框与阴影</span>
				</label>
				<label class="checkbox-row">
					<input type="checkbox" bind:checked={settings.cardFollowTheme} />
					<span>卡片跟随主题色</span>
				</label>
			</div>

			<div class="admin-card">
				<h3 class="admin-card-title">壁纸模式</h3>
				<p class="admin-card-desc">全站默认布局，访客仍可在设置面板里本地切换。</p>
				<select class="select" bind:value={settings.wallpaperMode}>
					<option value="fullscreen">全屏壁纸</option>
					<option value="banner">横幅壁纸</option>
					<option value="overlay">透明覆盖</option>
					<option value="none">纯色背景</option>
				</select>

				<div class="hint" style="margin-top: 16px">
					当前版本 v{settings.version}<br />
					最近更新：{settings.updatedAt.replace("T", " ").slice(0, 19)}
				</div>
			</div>
		</div>

		<div class="admin-card" style="margin-top: 14px">
			<h3 class="admin-card-title">生效说明</h3>
			<p class="admin-card-desc" style="margin-bottom: 0">
				主题默认值在构建期写进 HTML 与首屏脚本，因此生产环境需要重新构建才会对所有访客生效。
				开发环境（pnpm dev）保存后刷新即可看到。配置 BUILD_HOOK_URL 后，保存会自动触发部署平台的构建钩子。
			</p>
		</div>
	{/if}
</section>
