import { createHash, randomBytes } from "node:crypto";
import type { AstroCookies } from "astro";
import { SESSION_COOKIE, SESSION_TTL_MS } from "./config";
import { getDb } from "./db";
import { findUserById, type User } from "./users";

interface SessionRow {
	user_id: number;
	expires_at: string;
}

function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

export function createSession(userId: number, userAgent = ""): string {
	const db = getDb();
	const token = randomBytes(32).toString("base64url");
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

	db.prepare(
		`INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent)
		 VALUES (?, ?, ?, ?, ?)`,
	).run(
		hashToken(token),
		userId,
		now.toISOString(),
		expiresAt.toISOString(),
		userAgent.slice(0, 255),
	);

	// 顺手清理过期会话，避免表无限增长
	db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(
		now.toISOString(),
	);

	return token;
}

export function getSessionUser(token: string): User | null {
	const row = getDb()
		.prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?")
		.get(hashToken(token)) as unknown as SessionRow | undefined;

	if (!row) {
		return null;
	}
	if (row.expires_at < new Date().toISOString()) {
		destroySession(token);
		return null;
	}
	return findUserById(row.user_id);
}

export function destroySession(token: string): void {
	getDb()
		.prepare("DELETE FROM sessions WHERE token_hash = ?")
		.run(hashToken(token));
}

export function destroyUserSessions(userId: number): void {
	getDb().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function readSessionToken(cookies: AstroCookies): string | null {
	return cookies.get(SESSION_COOKIE)?.value ?? null;
}

export function getCurrentUser(cookies: AstroCookies): User | null {
	const token = readSessionToken(cookies);
	return token ? getSessionUser(token) : null;
}

export function setSessionCookie(
	cookies: AstroCookies,
	token: string,
	secure: boolean,
): void {
	cookies.set(SESSION_COOKIE, token, {
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure,
		maxAge: Math.floor(SESSION_TTL_MS / 1000),
	});
}

export function clearSessionCookie(cookies: AstroCookies): void {
	cookies.delete(SESSION_COOKIE, { path: "/" });
}

export function isSecureRequest(request: Request): boolean {
	return new URL(request.url).protocol === "https:";
}
