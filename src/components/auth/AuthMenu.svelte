<script lang="ts">
import { onMount } from "svelte";

interface CurrentUser {
	id: number;
	username: string;
	displayName: string;
	role: "admin" | "reader";
}

let user = $state<CurrentUser | null>(null);
let loaded = $state(false);
let open = $state(false);

onMount(() => {
	void (async () => {
		try {
			const response = await fetch("/api/auth/me/");
			const data = (await response.json()) as { user?: CurrentUser | null };
			user = data.user ?? null;
		} catch {
			user = null;
		} finally {
			loaded = true;
		}
	})();
});

async function logout(): Promise<void> {
	try {
		await fetch("/api/auth/logout/", { method: "POST" });
	} finally {
		window.location.href = "/";
	}
}
</script>

{#if loaded}
	{#if user}
		<div class="relative">
			<button
				type="button"
				class="btn-plain scale-animation rounded-lg h-11 px-3 active:scale-90 flex items-center gap-2"
				aria-label="账号菜单"
				aria-expanded={open}
				onclick={() => (open = !open)}
			>
				<span
					class="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white"
					style="background: var(--primary)"
				>
					{(user.displayName || user.username).slice(0, 1).toUpperCase()}
				</span>
				<span class="hidden text-sm md:inline">
					{user.displayName || user.username}
				</span>
			</button>

			{#if open}
				<div
					class="absolute right-0 top-12 z-50 w-44 overflow-hidden rounded-xl border border-black/10 bg-white/95 p-1 shadow-xl backdrop-blur dark:border-white/10 dark:bg-neutral-900/95"
				>
					<div class="px-3 py-2 text-[11px] text-black/45 dark:text-white/45">
						{user.role === "admin" ? "管理员" : "读者"} · @{user.username}
					</div>
					{#if user.role === "admin"}
						<a
							class="block rounded-lg px-3 py-2 text-sm transition hover:bg-black/5 dark:hover:bg-white/10"
							href="/admin/">后台管理</a
						>
					{/if}
					<button
						type="button"
						class="block w-full rounded-lg px-3 py-2 text-left text-sm transition hover:bg-black/5 dark:hover:bg-white/10"
						onclick={() => void logout()}>退出登录</button
					>
				</div>
			{/if}
		</div>
	{:else}
		<a
			href="/login/"
			aria-label="登录"
			class="btn-plain scale-animation rounded-lg h-11 w-11 active:scale-90 flex items-center justify-center"
		>
			<svg
				width="19"
				height="19"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
				<circle cx="12" cy="7" r="4"></circle>
			</svg>
		</a>
	{/if}
{/if}
