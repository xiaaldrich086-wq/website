import fs from "node:fs";
import path from "node:path";
import type { APIRoute } from "astro";
import { ensureBootstrapped } from "@/server/bootstrap";
import { IS_DEV, OUTBOX_DIR, siteUrl } from "@/server/config";
import {
	checkRateLimit,
	fail,
	getClientIp,
	isSameOrigin,
	json,
	normalizeString,
	readJson,
} from "@/server/http";
import { createResetToken } from "@/server/users";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	ensureBootstrapped();

	if (!isSameOrigin(request)) {
		return fail("非法请求来源", 403);
	}

	const ip = getClientIp(request);
	const limit = checkRateLimit(`forgot:${ip}`, 5, 30 * 60 * 1000);
	if (!limit.allowed) {
		return fail(`操作过于频繁，请 ${limit.retryAfter} 秒后再试`, 429);
	}

	const body = await readJson<{ login?: string }>(request);
	const login = normalizeString(body?.login, 120);
	if (!login) {
		return fail("请输入用户名或邮箱", 400);
	}

	const result = createResetToken(login);
	let devResetUrl: string | undefined;

	if (result) {
		const resetUrl = `${siteUrl()}/reset-password/?token=${result.token}`;
		devResetUrl = IS_DEV ? resetUrl : undefined;

		// 本地没有邮件服务：把重置链接写到 data/mail-outbox/，控制台也打一份
		try {
			fs.mkdirSync(OUTBOX_DIR, { recursive: true });
			const stamp = new Date().toISOString().replace(/[:.]/g, "-");
			fs.writeFileSync(
				path.join(OUTBOX_DIR, `${stamp}-${result.user.username}.txt`),
				[
					`收件人：${result.user.username}`,
					`重置链接（30 分钟内有效）：${resetUrl}`,
					"",
					"生产环境请配置 SMTP 或改用管理员重置。",
				].join("\n"),
				"utf8",
			);
		} catch {
			// 忽略落盘失败
		}

		console.log(`[auth] 密码重置链接（${result.user.username}）：${resetUrl}`);
	}

	// 无论账号是否存在都返回同一句话，避免账号枚举
	return json({
		ok: true,
		message:
			"如果账号存在，重置链接已生成，请查看 data/mail-outbox/ 或服务端日志。",
		devResetUrl,
	});
};
