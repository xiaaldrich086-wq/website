import type { APIRoute } from "astro";

// 该路由交给 Node 适配器在运行时处理，用来确认「静态站 + 少量 SSR」链路正常。
export const prerender = false;

export const GET: APIRoute = async () => {
	return new Response(
		JSON.stringify({
			ok: true,
			runtime: "node",
			time: new Date().toISOString(),
		}),
		{
			headers: {
				"Content-Type": "application/json; charset=utf-8",
				"Cache-Control": "no-store",
			},
		},
	);
};
