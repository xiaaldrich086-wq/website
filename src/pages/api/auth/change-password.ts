import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { MIN_PASSWORD_LENGTH } from "@/server/config";
import { fail, isSameOrigin, json, readJson } from "@/server/http";
import { verifyPassword } from "@/server/password";
import { destroyUserSessions, getCurrentUser } from "@/server/session";
import { findUserByLogin, setUserPassword } from "@/server/users";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const user = getCurrentUser(cookies);
	if (!user) {
		return fail("请先登录", 401);
	}

	const body = await readJson<{
		currentPassword?: string;
		newPassword?: string;
	}>(request);
	const currentPassword =
		typeof body?.currentPassword === "string" ? body.currentPassword : "";
	const newPassword =
		typeof body?.newPassword === "string" ? body.newPassword : "";

	const record = findUserByLogin(user.username);
	if (!record || !verifyPassword(currentPassword, record.passwordHash)) {
		return fail("当前密码不正确", 400);
	}
	if (newPassword.length < MIN_PASSWORD_LENGTH) {
		return fail(`新密码至少 ${MIN_PASSWORD_LENGTH} 位`, 400);
	}
	if (newPassword === currentPassword) {
		return fail("新密码不能与当前密码相同", 400);
	}

	setUserPassword(user.id, newPassword);
	destroyUserSessions(user.id);

	return json({ ok: true, message: "密码已更新，请重新登录" });
};
