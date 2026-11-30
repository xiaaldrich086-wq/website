import fs from "node:fs";
import path from "node:path";
import type { LIGHT_DARK_MODE, WALLPAPER_MODE } from "@/types/config";
import { SITE_SETTINGS_PATH } from "./config";

export interface ThemeSettings {
	version: number;
	themeColor: {
		hue: number;
		defaultMode: LIGHT_DARK_MODE;
	};
	wallpaperMode: WALLPAPER_MODE;
	cardBorder: boolean;
	cardFollowTheme: boolean;
	updatedAt: string;
}

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
	version: 1,
	themeColor: {
		hue: 250,
		defaultMode: "dark",
	},
	wallpaperMode: "fullscreen",
	cardBorder: true,
	cardFollowTheme: false,
	updatedAt: "2026-01-01T00:00:00.000Z",
};

const VALID_MODES: LIGHT_DARK_MODE[] = ["light", "dark", "system"];
const VALID_WALLPAPER_MODES: WALLPAPER_MODE[] = [
	"banner",
	"fullscreen",
	"overlay",
	"none",
];

function clampHue(value: unknown): number {
	const parsed =
		typeof value === "number" ? value : Number.parseInt(String(value), 10);
	if (!Number.isFinite(parsed)) {
		return DEFAULT_THEME_SETTINGS.themeColor.hue;
	}
	return Math.min(360, Math.max(0, Math.round(parsed)));
}

export function readThemeSettings(): ThemeSettings {
	try {
		const raw = fs.readFileSync(SITE_SETTINGS_PATH, "utf8");
		const parsed = JSON.parse(raw) as Partial<ThemeSettings>;
		return {
			version:
				typeof parsed.version === "number"
					? parsed.version
					: DEFAULT_THEME_SETTINGS.version,
			themeColor: {
				hue: clampHue(parsed.themeColor?.hue),
				defaultMode: VALID_MODES.includes(
					parsed.themeColor?.defaultMode as LIGHT_DARK_MODE,
				)
					? (parsed.themeColor?.defaultMode as LIGHT_DARK_MODE)
					: DEFAULT_THEME_SETTINGS.themeColor.defaultMode,
			},
			wallpaperMode: VALID_WALLPAPER_MODES.includes(
				parsed.wallpaperMode as WALLPAPER_MODE,
			)
				? (parsed.wallpaperMode as WALLPAPER_MODE)
				: DEFAULT_THEME_SETTINGS.wallpaperMode,
			cardBorder:
				typeof parsed.cardBorder === "boolean"
					? parsed.cardBorder
					: DEFAULT_THEME_SETTINGS.cardBorder,
			cardFollowTheme:
				typeof parsed.cardFollowTheme === "boolean"
					? parsed.cardFollowTheme
					: DEFAULT_THEME_SETTINGS.cardFollowTheme,
			updatedAt:
				typeof parsed.updatedAt === "string"
					? parsed.updatedAt
					: DEFAULT_THEME_SETTINGS.updatedAt,
		};
	} catch {
		return { ...DEFAULT_THEME_SETTINGS };
	}
}

export function writeThemeSettings(input: {
	hue: unknown;
	defaultMode: unknown;
	wallpaperMode: unknown;
	cardBorder: unknown;
	cardFollowTheme: unknown;
}): ThemeSettings {
	const current = readThemeSettings();
	const next: ThemeSettings = {
		version: current.version + 1,
		themeColor: {
			hue: clampHue(input.hue),
			defaultMode: VALID_MODES.includes(input.defaultMode as LIGHT_DARK_MODE)
				? (input.defaultMode as LIGHT_DARK_MODE)
				: current.themeColor.defaultMode,
		},
		wallpaperMode: VALID_WALLPAPER_MODES.includes(
			input.wallpaperMode as WALLPAPER_MODE,
		)
			? (input.wallpaperMode as WALLPAPER_MODE)
			: current.wallpaperMode,
		cardBorder:
			typeof input.cardBorder === "boolean"
				? input.cardBorder
				: current.cardBorder,
		cardFollowTheme:
			typeof input.cardFollowTheme === "boolean"
				? input.cardFollowTheme
				: current.cardFollowTheme,
		updatedAt: new Date().toISOString(),
	};

	fs.mkdirSync(path.dirname(SITE_SETTINGS_PATH), { recursive: true });
	const tmp = `${SITE_SETTINGS_PATH}.tmp`;
	fs.writeFileSync(tmp, `${JSON.stringify(next, null, "\t")}\n`, "utf8");
	fs.renameSync(tmp, SITE_SETTINGS_PATH);

	return next;
}
