import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { json } from "@/server/http";
import { getCurrentUser } from "@/server/session";

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
	ensureBootstrapped();

	const user = getCurrentUser(cookies);
	return json({ ok: true, user });
};
