import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const KEY_LENGTH = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

/**
 * 使用 Node 内置 scrypt 存储密码，格式：scrypt$N$r$p$salt$hash。
 * 不引入任何第三方加密依赖。
 */
export function hashPassword(password: string): string {
	const salt = randomBytes(16).toString("hex");
	const hash = scryptSync(password.normalize("NFKC"), salt, KEY_LENGTH, {
		N: SCRYPT_N,
		r: SCRYPT_R,
		p: SCRYPT_P,
	}).toString("hex");
	return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
	const parts = stored.split("$");
	if (parts.length !== 6 || parts[0] !== "scrypt") {
		return false;
	}

	const n = Number.parseInt(parts[1], 10);
	const r = Number.parseInt(parts[2], 10);
	const p = Number.parseInt(parts[3], 10);
	const salt = parts[4];
	const expected = Buffer.from(parts[5], "hex");

	if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) {
		return false;
	}

	const actual = scryptSync(password.normalize("NFKC"), salt, expected.length, {
		N: n,
		r,
		p,
	});
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}
