import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { triggerRebuild } from "@/server/build";
import { fail, isSameOrigin, json } from "@/server/http";
import { getCurrentUser } from "@/server/session";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const rebuild = await triggerRebuild();
	return json({
		ok: true,
		rebuild,
		message:
			rebuild === "triggered"
				? "已触发重新构建，约 1-2 分钟后生效"
				: "未配置 BUILD_HOOK_URL，请手动执行 pnpm build 或推送变更",
	});
};
