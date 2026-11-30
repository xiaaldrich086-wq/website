import path from "node:path";

/**
 * 服务端运行时路径与常量。
 *
 * 所有「可写数据」都放在项目根的 data/ 目录（已加入 .gitignore），
 * 不混进 src/，避免后台写入时污染源码树。
 * 生产环境可用 BLOG_DATA_DIR / BLOG_DB_PATH 覆盖。
 */
const projectRoot: string = process.env.BLOG_PROJECT_ROOT
	? path.resolve(process.env.BLOG_PROJECT_ROOT)
	: process.cwd();

export const PROJECT_ROOT: string = projectRoot;

export const DATA_DIR: string = process.env.BLOG_DATA_DIR
	? path.resolve(process.env.BLOG_DATA_DIR)
	: path.join(projectRoot, "data");

export const DB_PATH: string = process.env.BLOG_DB_PATH
	? path.resolve(process.env.BLOG_DB_PATH)
	: path.join(DATA_DIR, "blog.db");

export const POSTS_DIR: string = path.join(
	projectRoot,
	"src",
	"content",
	"posts",
);

export const TRASH_DIR: string = path.join(DATA_DIR, "trash");

export const OUTBOX_DIR: string = path.join(DATA_DIR, "mail-outbox");

/** 站点主题设置文件：被 siteConfig / backgroundWallpaper 在构建期导入。 */
export const SITE_SETTINGS_PATH: string = path.join(
	projectRoot,
	"src",
	"config",
	"site-settings.json",
);

export const SESSION_COOKIE: string = "firefly_session";

export const SESSION_TTL_MS: number = 7 * 24 * 60 * 60 * 1000;

export const RESET_TOKEN_TTL_MS: number = 30 * 60 * 1000;

export const MIN_PASSWORD_LENGTH: number = 8;

export const MAX_COMMENT_LENGTH: number = 2000;

// 只有明确处于 development 才算开发环境。
// 生产直接 `node dist/server/entry.mjs` 时 NODE_ENV 往往没设置，
// 若用 `!== "production"` 会把密码重置链接直接返回给调用方。
export const IS_DEV: boolean = process.env.NODE_ENV === "development";

/** 触发部署平台重新构建的 Webhook（Vercel Deploy Hook / CF Build Hook）。 */
export const BUILD_HOOK_URL: string | undefined = process.env.BUILD_HOOK_URL;

export function siteUrl(): string {
	return process.env.BLOG_SITE_URL ?? "http://localhost:4321";
}
