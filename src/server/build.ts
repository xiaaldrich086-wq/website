import { BUILD_HOOK_URL } from "./config";

/**
 * 触发部署平台重新构建。
 * 本地开发不需要：dev server 会直接监听 src/content 的变化。
 */
export async function triggerRebuild(): Promise<"triggered" | "manual"> {
	if (!BUILD_HOOK_URL) {
		return "manual";
	}
	try {
		const response = await fetch(BUILD_HOOK_URL, { method: "POST" });
		return response.ok ? "triggered" : "manual";
	} catch {
		return "manual";
	}
}
