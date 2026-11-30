<script lang="ts">
import { onMount } from "svelte";
import AccountPanel from "./AccountPanel.svelte";
import PostManager from "./PostManager.svelte";
import ThemeSettings from "./ThemeSettings.svelte";
import UserManager from "./UserManager.svelte";

interface AdminUser {
	id: number;
	username: string;
	email: string;
	role: string;
	displayName: string;
	createdAt: string;
}

interface Props {
	user: AdminUser;
}

let { user }: Props = $props();

type Tab = "overview" | "posts" | "theme" | "users" | "account";

let tab = $state<Tab>("overview");
let loggingOut = $state(false);
let stats = $state({ posts: 0, drafts: 0, users: 0 });
let statsLoaded = $state(false);

const tabs: { id: Tab; label: string }[] = [
	{ id: "overview", label: "概览" },
	{ id: "posts", label: "文章" },
	{ id: "theme", label: "主题" },
	{ id: "users", label: "用户" },
	{ id: "account", label: "账号" },
];

async function logout(): Promise<void> {
	loggingOut = true;
	try {
		await fetch("/api/auth/logout/", { method: "POST" });
	} finally {
		window.location.href = "/login/";
	}
}

async function loadStats(): Promise<void> {
	try {
		const [postsResponse, usersResponse] = await Promise.all([
			fetch("/api/admin/posts/"),
			fetch("/api/admin/users/"),
		]);
		const postsData = (await postsResponse.json()) as {
			posts?: { draft: boolean }[];
		};
		const usersData = (await usersResponse.json()) as {
			users?: unknown[];
		};
		const posts = postsData.posts ?? [];
		stats = {
			posts: posts.length,
			drafts: posts.filter((post) => post.draft).length,
			users: (usersData.users ?? []).length,
		};
		statsLoaded = true;
	} catch {
		statsLoaded = true;
	}
}

onMount(() => {
	void loadStats();
});
</script>

<div class="admin-shell">
	<aside class="admin-sidebar">
		<div class="admin-brand">
			<span class="auth-brand-dot"></span>
			<span>站点后台</span>
		</div>

		<nav class="admin-nav">
			{#each tabs as item (item.id)}
				<button
					class:active={tab === item.id}
					onclick={() => (tab = item.id)}
				>
					{item.label}
				</button>
			{/each}
		</nav>

		<div class="admin-user">
			<span class="mono">@{user.username}</span>
			<button class="link-button" onclick={() => void logout()} disabled={loggingOut}>
				登出
			</button>
		</div>
	</aside>

	<main class="admin-main">
		{#if tab === "overview"}
			<div class="admin-head">
				<div>
					<h2 class="admin-title">概览</h2>
					<p class="admin-desc">
						欢迎回来，{user.displayName}。这里改的是源码里的内容与配置，保存后会走构建流程。
					</p>
				</div>
			</div>

			<div class="admin-grid">
				<div class="stat">
					<div class="stat-value">{statsLoaded ? stats.posts : "—"}</div>
					<div class="stat-label">文章总数</div>
				</div>
				<div class="stat">
					<div class="stat-value">{statsLoaded ? stats.drafts : "—"}</div>
					<div class="stat-label">草稿</div>
				</div>
				<div class="stat">
					<div class="stat-value">{statsLoaded ? stats.users : "—"}</div>
					<div class="stat-label">注册用户</div>
				</div>
			</div>

			<div class="admin-card" style="margin-top: 14px">
				<h3 class="admin-card-title">怎么用</h3>
				<div class="hint" style="line-height: 1.9">
					1. 「文章」里新建或编辑，保存即写入 src/content/posts/*.md。<br />
					2. 本地开发（pnpm dev）保存后前台立即热更新。<br />
					3. 生产环境保存后需要重新构建；配置 BUILD_HOOK_URL 后会自动触发。<br />
					4. 「主题」里改色相、明暗、壁纸，保存并重新构建后对所有访客生效。<br />
					5. 读者账号只能评论；管理员可管理文章、主题与用户。
				</div>
				<div class="row" style="margin-top: 16px">
					<button class="btn btn-primary" onclick={() => (tab = "posts")}>
						去写文章
					</button>
					<button class="btn" onclick={() => (tab = "theme")}>调整主题</button>
					<a class="btn" href="/" target="_blank" rel="noreferrer">打开前台</a>
				</div>
			</div>
		{:else if tab === "posts"}
			<PostManager />
		{:else if tab === "theme"}
			<ThemeSettings />
		{:else if tab === "users"}
			<UserManager currentUserId={user.id} />
		{:else}
			<AccountPanel {user} />
		{/if}
	</main>
</div>
