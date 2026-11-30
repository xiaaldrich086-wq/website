/**
 * API 路由共用的请求/响应工具。
 */

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "no-store",
		},
	});
}

export function fail(message: string, status = 400): Response {
	return json({ ok: false, error: message }, status);
}

export async function readJson<T>(request: Request): Promise<T | null> {
	try {
		const raw = await request.json();
		if (!raw || typeof raw !== "object") {
			return null;
		}
		return raw as T;
	} catch {
		return null;
	}
}

/** 只允许同源写请求，配合 SameSite=Lax Cookie 抵御 CSRF。 */
export function isSameOrigin(request: Request): boolean {
	const source =
		request.headers.get("origin") ?? request.headers.get("referer") ?? "";
	if (!source) {
		// 浏览器之外的客户端（curl / 脚本）不带 Origin；
		// 此时仍需要有效的会话 Cookie，且 SameSite=Lax 会阻止跨站携带。
		return true;
	}

	try {
		const sourceUrl = new URL(source);
		const selfUrl = new URL(request.url);
		const hostHeader = request.headers.get("host") ?? "";
		return (
			sourceUrl.host === selfUrl.host ||
			(hostHeader !== "" && sourceUrl.host === hostHeader)
		);
	} catch {
		return false;
	}
}

export function getClientIp(request: Request): string {
	const forwarded = request.headers.get("x-forwarded-for");
	if (forwarded) {
		return forwarded.split(",")[0]?.trim() || "unknown";
	}
	return request.headers.get("x-real-ip") ?? "unknown";
}

/** 极简内存限流：单实例足够，多实例部署时可换成 Redis。 */
export function checkRateLimit(
	key: string,
	limit: number,
	windowMs: number,
): { allowed: boolean; retryAfter: number } {
	const now = Date.now();
	const bucket = rateBuckets.get(key);

	if (!bucket || bucket.resetAt <= now) {
		rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
		return { allowed: true, retryAfter: 0 };
	}

	if (bucket.count >= limit) {
		return {
			allowed: false,
			retryAfter: Math.ceil((bucket.resetAt - now) / 1000),
		};
	}

	bucket.count += 1;
	return { allowed: true, retryAfter: 0 };
}

export function normalizeString(value: unknown, maxLength: number): string {
	if (typeof value !== "string") {
		return "";
	}
	return value.trim().slice(0, maxLength);
}

export function isValidEmail(value: string): boolean {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidUsername(value: string): boolean {
	// 中文、字母、数字、下划线、连字符，3-20 位
	return /^[\p{L}\p{N}_-]{3,20}$/u.test(value);
}
