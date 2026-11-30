import { getDb } from "./db";
import { ensureAdminUser } from "./users";

let bootstrapped = false;

/** 每个后端 API 入口调用一次：建表 + 确保管理员账号存在。 */
export function ensureBootstrapped(): void {
	if (bootstrapped) {
		return;
	}
	getDb();
	ensureAdminUser();
	bootstrapped = true;
}
