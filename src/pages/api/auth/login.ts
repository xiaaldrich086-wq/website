import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { MIN_PASSWORD_LENGTH } from "@/server/config";
import {
	checkRateLimit,
	fail,
	getClientIp,
	isSameOrigin,
	json,
	normalizeString,
	readJson,
} from "@/server/http";
import { verifyPassword } from "@/server/password";
import {
	createSession,
	isSecureRequest,
	setSessionCookie,
} from "@/server/session";
import { findUserByLogin, type User } from "@/server/users";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const ip = getClientIp(request);
	const limit = checkRateLimit(`login:${ip}`, 10, 10 * 60 * 1000);
	if (!limit.allowed) {
		return fail(`尝试过于频繁，请 ${limit.retryAfter} 秒后再试`, 429);
	}

	const body = await readJson<{ login?: string; password?: string }>(request);
	const login = normalizeString(body?.login, 120);
	const password = typeof body?.password === "string" ? body.password : "";

	if (!login || password.length < MIN_PASSWORD_LENGTH) {
		return fail("请输入用户名和密码", 400);
	}

	const record = findUserByLogin(login);
	if (!record || !verifyPassword(password, record.passwordHash)) {
		return fail("用户名或密码错误", 401);
	}

	const token = createSession(
		record.id,
		request.headers.get("user-agent") ?? "",
	);
	setSessionCookie(cookies, token, isSecureRequest(request));

	const user: Omit<User, "createdAt"> & { createdAt: string } = {
		id: record.id,
		username: record.username,
		email: record.email,
		role: record.role,
		displayName: record.displayName,
		createdAt: record.createdAt,
	};

	return json({ ok: true, user });
};
