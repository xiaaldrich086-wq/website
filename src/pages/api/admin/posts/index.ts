import type { APIRoute } from "astro";
import type { PostInput } from "@/server/articles";
import { listPosts, savePost } from "@/server/articles";
import { ensureBootstrapped } from "@/server/bootstrap";
import { triggerRebuild } from "@/server/build";
import { fail, isSameOrigin, json, readJson } from "@/server/http";
import { getCurrentUser } from "@/server/session";

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}

	return json({ ok: true, posts: listPosts() });
};

export const POST: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const body = await readJson<PostInput>(request);
	if (!body) {
		return fail("请求体不是合法的 JSON", 400);
	}

	let result: ReturnType<typeof savePost>;
	try {
		result = savePost(body);
	} catch (error) {
		console.error("[admin] 写入文章失败：", error);
		return fail(
			"写入文章文件失败。请确认 src/content/posts 可写——Serverless 平台的文件系统通常是只读的，需要改用可写磁盘或 GitHub API。",
			500,
		);
	}

	if (!result.ok) {
		return fail(result.error, 400);
	}

	const rebuild = await triggerRebuild();
	return json({ ok: true, slug: result.slug, rebuild });
};
