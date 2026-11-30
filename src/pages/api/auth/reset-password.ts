import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { MIN_PASSWORD_LENGTH } from "@/server/config";
import { fail, isSameOrigin, json, readJson } from "@/server/http";
import { destroyUserSessions } from "@/server/session";
import { consumeResetToken } from "@/server/users";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	ensureBootstrapped();

	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const body = await readJson<{ token?: string; password?: string }>(request);
	const token = typeof body?.token === "string" ? body.token : "";
	const password = typeof body?.password === "string" ? body.password : "";

	if (!token) {
		return fail("重置链接无效", 400);
	}
	if (password.length < MIN_PASSWORD_LENGTH) {
		return fail(`密码至少 ${MIN_PASSWORD_LENGTH} 位`, 400);
	}

	const userId = consumeResetToken(token, password);
	if (!userId) {
		return fail("重置链接已失效，请重新申请", 400);
	}

	// 密码变更后让所有旧会话失效
	destroyUserSessions(userId);

	return json({ ok: true, message: "密码已更新，请重新登录" });
};
