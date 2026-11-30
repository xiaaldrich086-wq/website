import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { RESET_TOKEN_TTL_MS } from "./config";
import { getDb } from "./db";
import { hashPassword } from "./password";

export type Role = "admin" | "reader";

export interface User {
	id: number;
	username: string;
	email: string;
	role: Role;
	displayName: string;
	createdAt: string;
}

interface UserRow {
	id: number;
	username: string;
	email: string | null;
	role: string;
	display_name: string;
	created_at: string;
}

interface UserWithPasswordRow extends UserRow {
	password_hash: string;
}

function mapUser(row: UserRow): User {
	return {
		id: row.id,
		username: row.username,
		email: row.email ?? "",
		role: row.role === "admin" ? "admin" : "reader",
		displayName: row.display_name || row.username,
		createdAt: row.created_at,
	};
}

const USER_COLUMNS = "id, username, email, role, display_name, created_at";

export function findUserById(id: number): User | null {
	const row = getDb()
		.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`)
		.get(id) as unknown as UserRow | undefined;
	return row ? mapUser(row) : null;
}

export function findUserByLogin(
	login: string,
): (User & { passwordHash: string }) | null {
	const row = getDb()
		.prepare(
			`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE username = ? OR email = ?`,
		)
		.get(login, login) as unknown as UserWithPasswordRow | undefined;

	if (!row) {
		return null;
	}
	return { ...mapUser(row), passwordHash: row.password_hash };
}

export function countUsers(): number {
	const row = getDb().prepare("SELECT COUNT(*) AS total FROM users").get() as
		| { total: number }
		| undefined;
	return row?.total ?? 0;
}

export function listUsers(): User[] {
	const rows = getDb()
		.prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY created_at ASC`)
		.all() as unknown as UserRow[];
	return rows.map(mapUser);
}

export function createUser(input: {
	username: string;
	password: string;
	email?: string;
	role?: Role;
	displayName?: string;
}): { ok: true; user: User } | { ok: false; error: string } {
	const db = getDb();
	const existing = db
		.prepare(
			"SELECT id FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?)",
		)
		.get(input.username, input.email ?? null) as { id: number } | undefined;

	if (existing) {
		return { ok: false, error: "用户名或邮箱已被注册" };
	}

	const now = new Date().toISOString();
	const result = db
		.prepare(
			`INSERT INTO users (username, email, password_hash, role, display_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?)`,
		)
		.run(
			input.username,
			input.email || null,
			hashPassword(input.password),
			input.role ?? "reader",
			input.displayName || input.username,
			now,
		);

	const user = findUserById(Number(result.lastInsertRowid));
	if (!user) {
		return { ok: false, error: "创建用户失败" };
	}
	return { ok: true, user };
}

/**
 * 首次启动时确保存在管理员账号。
 * 优先使用 ADMIN_USERNAME / ADMIN_PASSWORD 环境变量；
 * 未配置密码时生成随机密码，写入 data/initial-admin.txt 并打印到控制台。
 */
export function ensureAdminUser(): void {
	const db = getDb();
	const existingAdmin = db
		.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
		.get() as { id: number } | undefined;

	if (existingAdmin) {
		return;
	}

	const username = (process.env.ADMIN_USERNAME ?? "admin").trim() || "admin";
	const password =
		process.env.ADMIN_PASSWORD?.trim() || randomBytes(12).toString("base64url");

	const result = createUser({ username, password, role: "admin" });
	if (!result.ok) {
		console.warn(`[auth] 初始化管理员失败：${result.error}`);
		return;
	}

	if (process.env.ADMIN_PASSWORD) {
		console.log(`[auth] 已创建管理员账号：${username}`);
		return;
	}

	const info = [
		"首次启动已创建管理员账号",
		`用户名：${username}`,
		`密码：${password}`,
		"请登录后立即修改密码，或设置 ADMIN_USERNAME / ADMIN_PASSWORD 后删除 data/blog.db 重新初始化。",
	].join("\n");

	console.warn(`\n${info}\n`);
	try {
		const dir = path.join(process.cwd(), "data");
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "initial-admin.txt"), `${info}\n`, "utf8");
	} catch {
		// 写文件失败不影响启动
	}
}

export function setUserRole(id: number, role: Role): void {
	getDb().prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
}

export function setUserPassword(id: number, password: string): void {
	getDb()
		.prepare(
			"UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires_at = NULL WHERE id = ?",
		)
		.run(hashPassword(password), id);
}

export function updateUserProfile(
	id: number,
	input: { displayName?: string; email?: string },
): void {
	const db = getDb();
	if (typeof input.displayName === "string") {
		db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(
			input.displayName,
			id,
		);
	}
	if (typeof input.email === "string") {
		db.prepare("UPDATE users SET email = ? WHERE id = ?").run(input.email, id);
	}
}

export function createResetToken(
	login: string,
): { token: string; user: User } | null {
	const db = getDb();
	const row = db
		.prepare(
			`SELECT ${USER_COLUMNS} FROM users WHERE username = ? OR email = ?`,
		)
		.get(login, login) as unknown as UserRow | undefined;
	if (!row) {
		return null;
	}

	const token = randomBytes(32).toString("hex");
	const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
	db.prepare(
		"UPDATE users SET reset_token = ?, reset_expires_at = ? WHERE id = ?",
	).run(token, expiresAt, row.id);

	return { token, user: mapUser(row) };
}

/** 消费重置令牌；成功时返回用户 id，便于注销该用户的全部旧会话。 */
export function consumeResetToken(
	token: string,
	password: string,
): number | null {
	const db = getDb();
	const row = db
		.prepare("SELECT id, reset_expires_at FROM users WHERE reset_token = ?")
		.get(token) as { id: number; reset_expires_at: string | null } | undefined;

	if (
		!row ||
		!row.reset_expires_at ||
		row.reset_expires_at < new Date().toISOString()
	) {
		return null;
	}

	setUserPassword(row.id, password);
	return row.id;
}
