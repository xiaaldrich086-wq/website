import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { triggerRebuild } from "@/server/build";
import { fail, isSameOrigin, json, readJson } from "@/server/http";
import { getCurrentUser } from "@/server/session";
import { readThemeSettings, writeThemeSettings } from "@/server/settings";

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}

	return json({ ok: true, settings: readThemeSettings() });
};

export const PUT: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const body = await readJson<{
		hue?: unknown;
		defaultMode?: unknown;
		wallpaperMode?: unknown;
		cardBorder?: unknown;
		cardFollowTheme?: unknown;
	}>(request);

	if (!body) {
		return fail("请求体不是合法的 JSON", 400);
	}

	let settings: ReturnType<typeof writeThemeSettings>;
	try {
		settings = writeThemeSettings({
			hue: body.hue,
			defaultMode: body.defaultMode,
			wallpaperMode: body.wallpaperMode,
			cardBorder: body.cardBorder,
			cardFollowTheme: body.cardFollowTheme,
		});
	} catch (error) {
		console.error("[admin] 写入主题设置失败：", error);
		return fail(
			"写入 src/config/site-settings.json 失败。请确认该文件可写（Serverless 平台通常是只读文件系统）。",
			500,
		);
	}

	const rebuild = await triggerRebuild();
	return json({ ok: true, settings, rebuild });
};
