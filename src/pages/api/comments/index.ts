import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { addComment, deleteComment, listComments } from "@/server/comments";
import {
	checkRateLimit,
	fail,
	getClientIp,
	isSameOrigin,
	json,
	readJson,
} from "@/server/http";
import { getCurrentUser } from "@/server/session";

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
	ensureBootstrapped();

	const slug = (url.searchParams.get("slug") ?? "").trim();
	if (!slug) {
		return fail("缺少 slug 参数", 400);
	}

	return json({ ok: true, comments: listComments(slug) });
};

export const POST: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user) {
		return fail("请先登录后再评论", 401);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const ip = getClientIp(request);
	const limit = checkRateLimit(`comment:${user.id}:${ip}`, 20, 10 * 60 * 1000);
	if (!limit.allowed) {
		return fail(`评论过于频繁，请 ${limit.retryAfter} 秒后再试`, 429);
	}

	const body = await readJson<{ slug?: string; content?: string }>(request);
	const slug = (body?.slug ?? "").trim();
	if (!slug) {
		return fail("缺少 slug 参数", 400);
	}
	if (slug.length > 200 || !/^[\p{L}\p{N}_./-]+$/u.test(slug)) {
		return fail("slug 格式不正确", 400);
	}

	const result = addComment(slug, user, body?.content ?? "");
	if (!result.ok) {
		return fail(result.error, 400);
	}

	return json({ ok: true, comment: result.comment }, 201);
};

export const DELETE: APIRoute = async ({ request, url, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user) {
		return fail("请先登录", 401);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const id = Number(url.searchParams.get("id"));
	if (!Number.isInteger(id) || id <= 0) {
		return fail("缺少评论 id", 400);
	}

	const result = deleteComment(id, user);
	if (!result.ok) {
		return fail(
			result.error ?? "删除失败",
			result.error === "评论不存在" ? 404 : 403,
		);
	}
	return json({ ok: true });
};
