<script lang="ts">
import { onMount } from "svelte";

interface UserItem {
	id: number;
	username: string;
	email: string;
	role: "admin" | "reader";
	displayName: string;
	createdAt: string;
}

interface Props {
	currentUserId: number;
}

let { currentUserId }: Props = $props();

let users = $state<UserItem[]>([]);
let loading = $state(true);
let error = $state("");
let notice = $state("");

async function api(
	url: string,
	options: RequestInit = {},
): Promise<Record<string, unknown>> {
	const response = await fetch(url, options);
	const data = (await response.json().catch(() => ({}))) as Record<
		string,
		unknown
	>;
	if (!response.ok || data.ok === false) {
		throw new Error(
			typeof data.error === "string"
				? data.error
				: `请求失败（${response.status}）`,
		);
	}
	return data;
}

async function load(): Promise<void> {
	loading = true;
	error = "";
	try {
		const data = await api("/api/admin/users/");
		users = (data.users as UserItem[]) ?? [];
	} catch (err) {
		error = err instanceof Error ? err.message : "加载用户失败";
	} finally {
		loading = false;
	}
}

async function patch(
	id: number,
	payload: Record<string, unknown>,
): Promise<void> {
	error = "";
	notice = "";
	try {
		const data = await api("/api/admin/users/", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id, ...payload }),
		});
		users = (data.users as UserItem[]) ?? users;
		notice = "已更新";
	} catch (err) {
		error = err instanceof Error ? err.message : "更新失败";
	}
}

async function toggleRole(user: UserItem): Promise<void> {
	await patch(user.id, { role: user.role === "admin" ? "reader" : "admin" });
}

async function resetPassword(user: UserItem): Promise<void> {
	const password = window.prompt(`为 ${user.username} 设置新密码（至少 8 位）`);
	if (!password) return;
	await patch(user.id, { password });
}

onMount(() => {
	void load();
});
</script>

<section>
	<div class="admin-head">
		<div>
			<h2 class="admin-title">用户</h2>
			<p class="admin-desc">管理员可编辑文章与主题，读者只能浏览与评论。</p>
		</div>
		<button class="btn" onclick={() => void load()}>刷新</button>
	</div>

	{#if error}
		<div class="alert alert-error">{error}</div>
	{/if}
	{#if notice}
		<div class="alert alert-success">{notice}</div>
	{/if}

	<div class="admin-card">
		{#if loading}
			<div class="empty">加载中…</div>
		{:else if users.length === 0}
			<div class="empty">还没有用户</div>
		{:else}
			<div class="list">
				{#each users as user (user.id)}
					<div class="list-row">
						<div class="list-main">
							<div class="list-title">
								{user.displayName}
								{#if user.id === currentUserId}
									<span class="badge badge-primary">我</span>
								{/if}
							</div>
							<div class="list-meta">
								<span class="mono">@{user.username}</span>
								{#if user.email}<span>{user.email}</span>{/if}
								<span class="badge" class:badge-primary={user.role === "admin"}>
									{user.role === "admin" ? "管理员" : "读者"}
								</span>
								<span>注册于 {user.createdAt.slice(0, 10)}</span>
							</div>
						</div>
						<div class="list-actions">
							<button class="btn btn-sm" onclick={() => void toggleRole(user)}>
								{user.role === "admin" ? "设为读者" : "设为管理员"}
							</button>
							<button class="btn btn-sm" onclick={() => void resetPassword(user)}>
								重置密码
							</button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</section>
