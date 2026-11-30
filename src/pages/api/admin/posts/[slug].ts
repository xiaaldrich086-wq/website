import type { APIRoute } from "astro";
import { deletePost, getPost } from "@/server/articles";
import { ensureBootstrapped } from "@/server/bootstrap";
import { triggerRebuild } from "@/server/build";
import { fail, isSameOrigin, json } from "@/server/http";
import { getCurrentUser } from "@/server/session";

export const prerender = false;

export const GET: APIRoute = async ({ params, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}

	const slug = params.slug ?? "";
	const post = getPost(slug);
	if (!post) {
		return fail("文章不存在", 404);
	}

	return json({ ok: true, post });
};

export const DELETE: APIRoute = async ({ params, request, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	let result: ReturnType<typeof deletePost>;
	try {
		result = deletePost(params.slug ?? "");
	} catch (error) {
		console.error("[admin] 删除文章失败：", error);
		return fail(
			"删除失败。请确认 src/content/posts 与 data/trash 可写（Serverless 平台通常是只读文件系统）。",
			500,
		);
	}

	if (!result.ok) {
		return fail(result.error ?? "删除失败", 400);
	}

	const rebuild = await triggerRebuild();
	return json({ ok: true, rebuild });
};
