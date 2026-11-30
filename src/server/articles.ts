import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { pinyin } from "pinyin-pro";
import { POSTS_DIR, TRASH_DIR } from "./config";

export interface PostSummary {
	slug: string;
	title: string;
	description: string;
	published: string;
	updated: string;
	draft: boolean;
	pinned: boolean;
	category: string;
	tags: string[];
	password: boolean;
	mtime: string;
}

export interface PostDetail extends PostSummary {
	body: string;
	image: string;
	author: string;
	series: string;
	seriesOrder: number | null;
	passwordHint: string;
	comment: boolean;
}

export interface PostInput {
	slug?: string;
	originalSlug?: string;
	title: string;
	description?: string;
	published?: string;
	updated?: string;
	draft?: boolean;
	pinned?: boolean;
	image?: string;
	category?: string;
	tags?: string[];
	author?: string;
	series?: string;
	seriesOrder?: number | null;
	password?: string;
	passwordHint?: string;
	comment?: boolean;
	body: string;
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;

function todayString(): string {
	return new Date().toISOString().slice(0, 10);
}

function normalizeDate(value: unknown, fallback: string): string {
	// gray-matter 会把 YAML 里的 `published: 2026-01-01` 解析成 Date 对象，
	// 只处理 string 会让所有文章日期退化成“今天”，并覆盖旧文章的发布日期。
	if (value instanceof Date) {
		return Number.isNaN(value.getTime())
			? fallback
			: value.toISOString().slice(0, 10);
	}
	if (typeof value !== "string" || value.trim() === "") {
		return fallback;
	}
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) {
		return fallback;
	}
	return date.toISOString().slice(0, 10);
}

export function slugify(title: string): string {
	const ascii = pinyin(title, { toneType: "none", type: "array" })
		.join("-")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);

	return ascii || `post-${Date.now()}`;
}

function resolvePostPath(slug: string): string | null {
	if (!SLUG_PATTERN.test(slug)) {
		return null;
	}
	const filePath = path.resolve(POSTS_DIR, `${slug}.md`);
	const root = path.resolve(POSTS_DIR) + path.sep;
	if (!filePath.startsWith(root)) {
		return null;
	}
	return filePath;
}

function readSummary(
	slug: string,
	filePath: string,
	stat: fs.Stats,
): PostSummary {
	const raw = fs.readFileSync(filePath, "utf8");
	const parsed = matter(raw);
	const data = parsed.data as Record<string, unknown>;

	return {
		slug,
		title: typeof data.title === "string" ? data.title : slug,
		description: typeof data.description === "string" ? data.description : "",
		published: normalizeDate(data.published, todayString()),
		updated: normalizeDate(data.updated, ""),
		draft: data.draft === true,
		pinned: data.pinned === true,
		category: typeof data.category === "string" ? data.category : "",
		tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
		password: typeof data.password === "string" && data.password.length > 0,
		mtime: stat.mtime.toISOString(),
	};
}

export function listPosts(): PostSummary[] {
	if (!fs.existsSync(POSTS_DIR)) {
		return [];
	}

	const files = fs
		.readdirSync(POSTS_DIR)
		.filter((name) => name.endsWith(".md") || name.endsWith(".mdx"));

	const posts: PostSummary[] = [];
	for (const name of files) {
		const filePath = path.join(POSTS_DIR, name);
		const stat = fs.statSync(filePath);
		const slug = name.replace(/\.(md|mdx)$/i, "");
		try {
			posts.push(readSummary(slug, filePath, stat));
		} catch (error) {
			console.warn(`[articles] 跳过无法解析的文章 ${name}:`, error);
		}
	}

	return posts.sort((a, b) => {
		if (a.pinned !== b.pinned) {
			return a.pinned ? -1 : 1;
		}
		return b.published.localeCompare(a.published);
	});
}

export function getPost(slug: string): PostDetail | null {
	const filePath = resolvePostPath(slug);
	if (!filePath || !fs.existsSync(filePath)) {
		return null;
	}

	const raw = fs.readFileSync(filePath, "utf8");
	const parsed = matter(raw);
	const data = parsed.data as Record<string, unknown>;
	const stat = fs.statSync(filePath);

	return {
		...readSummary(slug, filePath, stat),
		body: parsed.content,
		image: typeof data.image === "string" ? data.image : "",
		author: typeof data.author === "string" ? data.author : "",
		series: typeof data.series === "string" ? data.series : "",
		seriesOrder: typeof data.seriesOrder === "number" ? data.seriesOrder : null,
		passwordHint:
			typeof data.passwordHint === "string" ? data.passwordHint : "",
		comment: data.comment !== false,
	};
}

function yamlString(value: string): string {
	return JSON.stringify(value);
}

function buildFrontmatter(input: PostInput, published: string): string {
	const lines: string[] = ["---"];
	lines.push(`title: ${yamlString(input.title.trim())}`);
	lines.push(`published: ${published}`);
	if (input.updated) {
		lines.push(`updated: ${input.updated}`);
	}
	lines.push(`draft: ${input.draft === true}`);
	lines.push(`description: ${yamlString(input.description ?? "")}`);
	lines.push(`image: ${yamlString(input.image ?? "")}`);
	lines.push(
		`tags: [${(input.tags ?? [])
			.map((tag) => tag.trim())
			.filter(Boolean)
			.map(yamlString)
			.join(", ")}]`,
	);
	lines.push(`category: ${yamlString(input.category ?? "")}`);
	lines.push(`pinned: ${input.pinned === true}`);
	lines.push(`author: ${yamlString(input.author ?? "")}`);
	lines.push(`comment: ${input.comment !== false}`);
	if (input.password) {
		lines.push(`password: ${yamlString(input.password)}`);
		lines.push(`passwordHint: ${yamlString(input.passwordHint ?? "")}`);
	}
	if (input.series) {
		lines.push(`series: ${yamlString(input.series)}`);
		if (typeof input.seriesOrder === "number") {
			lines.push(`seriesOrder: ${input.seriesOrder}`);
		}
	}
	lines.push("---");
	return lines.join("\n");
}

function moveToTrash(slug: string): void {
	const filePath = resolvePostPath(slug);
	if (!filePath || !fs.existsSync(filePath)) {
		return;
	}
	fs.mkdirSync(TRASH_DIR, { recursive: true });
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	fs.renameSync(filePath, path.join(TRASH_DIR, `${slug}-${stamp}.md`));
}

export function savePost(
	input: PostInput,
): { ok: true; slug: string } | { ok: false; error: string } {
	const title = input.title?.trim();
	if (!title) {
		return { ok: false, error: "标题不能为空" };
	}

	const slug = (input.slug?.trim() || slugify(title)).toLowerCase();
	if (!SLUG_PATTERN.test(slug)) {
		return {
			ok: false,
			error: "别名只能包含小写字母、数字和连字符（1-80 位）",
		};
	}

	if (!input.body?.trim()) {
		return { ok: false, error: "正文不能为空" };
	}

	const target = resolvePostPath(slug);
	if (!target) {
		return { ok: false, error: "非法的文章别名" };
	}

	const originalSlug = input.originalSlug?.trim();
	const originalPath = originalSlug ? resolvePostPath(originalSlug) : null;

	// 改别名时若目标已存在且不是自己，拒绝覆盖
	if (originalPath && originalSlug !== slug && fs.existsSync(target)) {
		return { ok: false, error: `别名 ${slug} 已被占用` };
	}

	if (!originalPath && fs.existsSync(target)) {
		return { ok: false, error: `别名 ${slug} 已被占用` };
	}

	const existing =
		originalPath && fs.existsSync(originalPath)
			? matter(fs.readFileSync(originalPath, "utf8"))
			: null;
	const existingData = (existing?.data ?? {}) as Record<string, unknown>;
	// 表单没填日期时保留原发布日期，避免编辑旧文章把日期改成今天
	const published = normalizeDate(
		input.published || existingData.published,
		todayString(),
	);
	const updated = input.updated
		? normalizeDate(input.updated, "")
		: new Date().toISOString().slice(0, 10);

	const frontmatter = buildFrontmatter({ ...input, updated }, published);
	const output = `${frontmatter}\n\n${input.body.replace(/^\s*\n/, "").trimEnd()}\n`;

	fs.mkdirSync(POSTS_DIR, { recursive: true });
	const tmp = `${target}.tmp`;
	fs.writeFileSync(tmp, output, "utf8");
	fs.renameSync(tmp, target);

	if (originalPath && originalSlug !== slug && fs.existsSync(originalPath)) {
		moveToTrash(originalSlug ?? "");
	}

	return { ok: true, slug };
}

export function deletePost(slug: string): { ok: boolean; error?: string } {
	const filePath = resolvePostPath(slug);
	if (!filePath || !fs.existsSync(filePath)) {
		return { ok: false, error: "文章不存在" };
	}
	moveToTrash(slug);
	return { ok: true };
}
