import { MAX_COMMENT_LENGTH } from "./config";
import { getDb } from "./db";
import type { User } from "./users";

export interface CommentItem {
	id: number;
	slug: string;
	content: string;
	createdAt: string;
	author: {
		id: number;
		username: string;
		displayName: string;
		role: "admin" | "reader";
	};
}

interface CommentRow {
	id: number;
	slug: string;
	content: string;
	created_at: string;
	user_id: number;
	username: string;
	display_name: string;
	role: string;
}

export function listComments(slug: string, limit = 200): CommentItem[] {
	const rows = getDb()
		.prepare(
			`SELECT c.id, c.slug, c.content, c.created_at, u.id AS user_id,
			        u.username, u.display_name, u.role
			 FROM comments c
			 JOIN users u ON u.id = c.user_id
			 WHERE c.slug = ? AND c.status = 'visible'
			 ORDER BY c.created_at ASC
			 LIMIT ?`,
		)
		.all(slug, limit) as unknown as CommentRow[];

	return rows.map((row) => ({
		id: row.id,
		slug: row.slug,
		content: row.content,
		createdAt: row.created_at,
		author: {
			id: row.user_id,
			username: row.username,
			displayName: row.display_name || row.username,
			role: row.role === "admin" ? "admin" : "reader",
		},
	}));
}

export function countComments(slug: string): number {
	const row = getDb()
		.prepare(
			"SELECT COUNT(*) AS total FROM comments WHERE slug = ? AND status = 'visible'",
		)
		.get(slug) as { total: number } | undefined;
	return row?.total ?? 0;
}

export function addComment(
	slug: string,
	user: User,
	content: string,
): { ok: true; comment: CommentItem } | { ok: false; error: string } {
	const text = content.trim();
	if (!text) {
		return { ok: false, error: "评论内容不能为空" };
	}
	if (text.length > MAX_COMMENT_LENGTH) {
		return { ok: false, error: `评论最多 ${MAX_COMMENT_LENGTH} 字` };
	}

	const db = getDb();
	const createdAt = new Date().toISOString();
	const result = db
		.prepare(
			"INSERT INTO comments (slug, user_id, content, created_at, status) VALUES (?, ?, ?, ?, 'visible')",
		)
		.run(slug, user.id, text, createdAt);

	return {
		ok: true,
		comment: {
			id: Number(result.lastInsertRowid),
			slug,
			content: text,
			createdAt,
			author: {
				id: user.id,
				username: user.username,
				displayName: user.displayName,
				role: user.role,
			},
		},
	};
}

export function deleteComment(
	id: number,
	user: User,
): { ok: boolean; error?: string } {
	const row = getDb()
		.prepare("SELECT user_id FROM comments WHERE id = ?")
		.get(id) as { user_id: number } | undefined;

	if (!row) {
		return { ok: false, error: "评论不存在" };
	}
	if (row.user_id !== user.id && user.role !== "admin") {
		return { ok: false, error: "没有权限删除这条评论" };
	}

	getDb().prepare("DELETE FROM comments WHERE id = ?").run(id);
	return { ok: true };
}
