import type { APIRoute } from "astro";
import { fail, isSameOrigin, json } from "@/server/http";
import {
	clearSessionCookie,
	destroySession,
	readSessionToken,
} from "@/server/session";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const token = readSessionToken(cookies);
	if (token) {
		destroySession(token);
	}
	clearSessionCookie(cookies);

	return json({ ok: true });
};
