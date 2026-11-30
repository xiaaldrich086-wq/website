import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { MIN_PASSWORD_LENGTH } from "@/server/config";
import {
	checkRateLimit,
	fail,
	getClientIp,
	isSameOrigin,
	isValidEmail,
	isValidUsername,
	json,
	normalizeString,
	readJson,
} from "@/server/http";
import {
	createSession,
	isSecureRequest,
	setSessionCookie,
} from "@/server/session";
import { createUser } from "@/server/users";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	ensureBootstrapped();

	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const ip = getClientIp(request);
	const limit = checkRateLimit(`register:${ip}`, 5, 30 * 60 * 1000);
	if (!limit.allowed) {
		return fail(`注册过于频繁，请 ${limit.retryAfter} 秒后再试`, 429);
	}

	const body = await readJson<{
		username?: string;
		email?: string;
		password?: string;
		displayName?: string;
	}>(request);

	const username = normalizeString(body?.username, 20);
	const email = normalizeString(body?.email, 120);
	const password = typeof body?.password === "string" ? body.password : "";
	const displayName = normalizeString(body?.displayName, 40);

	if (!isValidUsername(username)) {
		return fail("用户名需为 3-20 位中文、字母、数字、下划线或连字符", 400);
	}
	if (email && !isValidEmail(email)) {
		return fail("邮箱格式不正确", 400);
	}
	if (password.length < MIN_PASSWORD_LENGTH) {
		return fail(`密码至少 ${MIN_PASSWORD_LENGTH} 位`, 400);
	}

	const result = createUser({
		username,
		password,
		email: email || undefined,
		displayName: displayName || username,
		role: "reader",
	});

	if (!result.ok) {
		return fail(result.error, 409);
	}

	const token = createSession(
		result.user.id,
		request.headers.get("user-agent") ?? "",
	);
	setSessionCookie(cookies, token, isSecureRequest(request));

	return json({ ok: true, user: result.user }, 201);
};
