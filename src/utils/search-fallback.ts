import type { SearchResult } from "@/global";
import { getPostUrlBySlug, url } from "@/utils/url-utils";

/**
 * 本地检索兜底
 *
 * Pagefind 只在生产构建后才有索引（见 Navbar.astro 里 `import.meta.env.PROD` 的按需加载），
 * 所以 dev 下、以及 Pagefind 加载失败时，导航栏搜索与 /search/ 页只能返回写死的假结果——
 * 与用户输入无关，表现为「搜索没反应」。
 *
 * 这里复用站内本来就有的 /api/allPostMeta.json（构建期由内容集合生成，dev/prod 均可访问）
 * 在前端做一次轻量检索：标题 / 分类 / 描述命中即返回，命中词用 <mark> 高亮，
 * 输出结构与 Pagefind 的 SearchResult 一致，两个搜索入口的渲染代码无需改动。
 */

interface PostMetaItem {
	id: string;
	title: string;
	description: string;
	category: string;
	published: number;
	password: boolean;
}

const EXCERPT_LENGTH = 80;

let indexPromise: Promise<PostMetaItem[]> | null = null;

/** 拉取并缓存全站文章元数据；失败时退化为空索引，不影响页面其它功能 */
function loadIndex(): Promise<PostMetaItem[]> {
	indexPromise ??= fetch(url("/api/allPostMeta.json"))
		.then((res) => (res.ok ? (res.json() as Promise<PostMetaItem[]>) : []))
		.catch(() => []);
	return indexPromise;
}

/** 预热索引：让首次输入不必等待网络 */
export function prewarmSearchIndex(): void {
	void loadIndex();
}

/**
 * Pagefind 是否真的可用。
 *
 * Navbar 的加载器在失败时会留一个带 `__failed` 标记的占位对象，
 * 若只判断 `window.pagefind` 的真假，会把"加载失败"当成"索引就绪"，
 * 于是两个搜索入口都走不到下面的元数据兜底 —— 搜什么都找不到。
 */
export function pagefindReady(): boolean {
	const pf = (window as unknown as { pagefind?: { __failed?: boolean } })
		.pagefind;
	return Boolean(pf && !pf.__failed);
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 转义后高亮命中词（结果用 {@html} 渲染，必须先转义再插标签） */
function highlight(text: string, keyword: string): string {
	const safe = escapeHtml(text);
	if (!keyword) return safe;
	const pattern = new RegExp(escapeRegExp(escapeHtml(keyword)), "gi");
	return safe.replace(pattern, (match) => `<mark>${match}</mark>`);
}

/** 截取命中词附近的片段，避免长描述把面板撑爆 */
function excerptAround(text: string, keyword: string): string {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= EXCERPT_LENGTH) return clean;

	const index = clean.toLowerCase().indexOf(keyword.toLowerCase());
	if (index < 0) return `${clean.slice(0, EXCERPT_LENGTH)}…`;

	const start = Math.max(0, index - Math.floor(EXCERPT_LENGTH / 3));
	const end = Math.min(clean.length, start + EXCERPT_LENGTH);
	return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

interface ScoredPost {
	post: PostMetaItem;
	score: number;
}

/**
 * 在文章元数据里检索关键词。
 * 多个关键词按空格拆分，全部命中才算匹配；标题 > 分类 > 描述 的权重排序。
 */
export async function searchPostIndex(
	keyword: string,
	limit = 8,
): Promise<SearchResult[]> {
	const query = keyword.trim();
	if (!query) return [];

	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return [];

	const index = await loadIndex();

	const scored: ScoredPost[] = [];
	for (const post of index) {
		if (post.password) continue;

		const title = (post.title || "").toLowerCase();
		const category = (post.category || "").toLowerCase();
		const description = (post.description || "").toLowerCase();

		let score = 0;
		let matchedAll = true;
		for (const term of terms) {
			if (title.includes(term)) score += 10;
			else if (category.includes(term)) score += 4;
			else if (description.includes(term)) score += 2;
			else {
				matchedAll = false;
				break;
			}
		}
		if (matchedAll) scored.push({ post, score });
	}

	scored.sort(
		(a, b) =>
			b.score - a.score || (b.post.published || 0) - (a.post.published || 0),
	);

	return scored.slice(0, limit).map(({ post }) => ({
		url: getPostUrlBySlug(post.id),
		meta: { title: highlight(post.title || "", query) },
		excerpt: highlight(
			excerptAround(post.description || post.title || "", query),
			query,
		),
	}));
}
