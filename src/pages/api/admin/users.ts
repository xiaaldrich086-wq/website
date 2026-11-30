import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { MIN_PASSWORD_LENGTH } from "@/server/config";
import { fail, isSameOrigin, json, readJson } from "@/server/http";
import { destroyUserSessions, getCurrentUser } from "@/server/session";
import {
	listUsers,
	type Role,
	setUserPassword,
	setUserRole,
} from "@/server/users";

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}

	return json({ ok: true, users: listUsers() });
};

export const PATCH: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	if (!user || user.role !== "admin") {
		return fail("需要管理员权限", 403);
	}
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const body = await readJson<{
		id?: number;
		role?: string;
		password?: string;
	}>(request);

	const targetId = Number(body?.id);
	if (!Number.isInteger(targetId) || targetId <= 0) {
		return fail("缺少用户 id", 400);
	}

	const users = listUsers();
	const target = users.find((item) => item.id === targetId);
	if (!target) {
		return fail("用户不存在", 404);
	}

	if (body?.role === "admin" || body?.role === "reader") {
		const role: Role = body.role;
		if (target.id === user.id && role !== "admin") {
			return fail("不能取消自己的管理员权限", 400);
		}
		const admins = users.filter((item) => item.role === "admin");
		if (target.role === "admin" && role === "reader" && admins.length <= 1) {
			return fail("至少要保留一名管理员", 400);
		}
		setUserRole(target.id, role);
	}

	if (typeof body?.password === "string" && body.password.length > 0) {
		if (body.password.length < MIN_PASSWORD_LENGTH) {
			return fail(`密码至少 ${MIN_PASSWORD_LENGTH} 位`, 400);
		}
		setUserPassword(target.id, body.password);
		destroyUserSessions(target.id);
	}

	return json({ ok: true, users: listUsers() });
};
