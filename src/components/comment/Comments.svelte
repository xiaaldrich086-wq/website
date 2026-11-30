<script lang="ts">
import { onMount } from "svelte";

interface CommentItem {
	id: number;
	content: string;
	createdAt: string;
	author: {
		id: number;
		username: string;
		displayName: string;
		role: "admin" | "reader";
	};
}

interface CurrentUser {
	id: number;
	username: string;
	displayName: string;
	role: "admin" | "reader";
}

interface Props {
	slug: string;
}

let { slug }: Props = $props();

let comments = $state<CommentItem[]>([]);
let user = $state<CurrentUser | null>(null);
let loading = $state(true);
let submitting = $state(false);
let content = $state("");
let error = $state("");
let loadedUser = $state(false);

async function load(): Promise<void> {
	loading = true;
	try {
		const response = await fetch(
			`/api/comments/?slug=${encodeURIComponent(slug)}`,
		);
		const data = (await response.json()) as { comments?: CommentItem[] };
		comments = data.comments ?? [];
	} catch {
		comments = [];
	} finally {
		loading = false;
	}
}

async function submit(): Promise<void> {
	if (!content.trim()) return;
	submitting = true;
	error = "";
	try {
		const response = await fetch("/api/comments/", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ slug, content }),
		});
		const data = (await response.json()) as {
			ok?: boolean;
			error?: string;
			comment?: CommentItem;
		};
		if (!response.ok || data.ok === false) {
			throw new Error(data.error ?? "发表失败");
		}
		if (data.comment) {
			comments = [...comments, data.comment];
		}
		content = "";
	} catch (err) {
		error = err instanceof Error ? err.message : "发表失败";
	} finally {
		submitting = false;
	}
}

async function remove(id: number): Promise<void> {
	if (!window.confirm("确定删除这条评论？")) return;
	try {
		const response = await fetch(`/api/comments/?id=${id}`, {
			method: "DELETE",
		});
		if (response.ok) {
			comments = comments.filter((item) => item.id !== id);
		}
	} catch {
		// 忽略网络错误
	}
}

function formatTime(value: string): string {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return date.toLocaleString("zh-CN", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

onMount(() => {
	void load();
	void (async () => {
		try {
			const response = await fetch("/api/auth/me/");
			const data = (await response.json()) as { user?: CurrentUser | null };
			user = data.user ?? null;
		} catch {
			user = null;
		} finally {
			loadedUser = true;
		}
	})();
});
</script>

<section class="mt-10">
	<div class="mb-4 flex items-center gap-3">
		<h2 class="text-lg font-bold">评论</h2>
		<span class="text-sm text-black/40 dark:text-white/40">
			{comments.length} 条
		</span>
	</div>

	{#if loadedUser}
		{#if user}
			<div class="mb-6 rounded-xl border border-black/8 bg-black/[0.02] p-4 dark:border-white/10 dark:bg-white/[0.03]">
				<div class="mb-2 text-sm text-black/60 dark:text-white/60">
					以 <span class="font-semibold">{user.displayName}</span> 的身份评论
				</div>
				<textarea
					class="w-full resize-y rounded-lg border border-black/10 bg-white/70 p-3 text-sm outline-none transition focus:border-(--primary) dark:border-white/10 dark:bg-black/30"
					rows="3"
					maxlength="2000"
					bind:value={content}
					placeholder="说点什么…支持纯文本"
				></textarea>
				<div class="mt-2 flex items-center justify-between">
					<span class="text-xs text-black/35 dark:text-white/35">
						{content.length} / 2000
					</span>
					<button
						class="rounded-lg bg-(--primary) px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-40"
						disabled={submitting || !content.trim()}
						onclick={() => void submit()}
					>
						{submitting ? "发送中…" : "发表评论"}
					</button>
				</div>
				{#if error}
					<p class="mt-2 text-xs text-red-500">{error}</p>
				{/if}
			</div>
		{:else}
			<div class="mb-6 rounded-xl border border-black/8 bg-black/[0.02] p-4 text-sm dark:border-white/10 dark:bg-white/[0.03]">
				<a class="font-semibold text-(--primary)" href="/login/">登录</a>
				后即可评论，还没有账号？
				<a class="font-semibold text-(--primary)" href="/login/?mode=register">注册一个</a>。
			</div>
		{/if}
	{/if}

	{#if loading}
		<p class="text-sm text-black/40 dark:text-white/40">加载评论…</p>
	{:else if comments.length === 0}
		<p class="text-sm text-black/40 dark:text-white/40">
			还没有评论，来占个沙发。
		</p>
	{:else}
		<div class="flex flex-col gap-3">
			{#each comments as comment (comment.id)}
				<article class="rounded-xl border border-black/8 bg-white/40 p-4 dark:border-white/10 dark:bg-white/[0.03]">
					<header class="mb-2 flex flex-wrap items-center gap-2 text-sm">
						<span
							class="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-white"
							style="background: var(--primary)"
						>
							{(comment.author.displayName || comment.author.username)
								.slice(0, 1)
								.toUpperCase()}
						</span>
						<span class="font-semibold">
							{comment.author.displayName || comment.author.username}
						</span>
						{#if comment.author.role === "admin"}
							<span class="rounded-full bg-(--primary)/12 px-2 py-0.5 text-[10px] text-(--primary)">站主</span>
						{/if}
						<span class="text-xs text-black/35 dark:text-white/35">
							{formatTime(comment.createdAt)}
						</span>
						{#if user && (user.id === comment.author.id || user.role === "admin")}
							<button
								class="ml-auto text-xs text-black/30 transition hover:text-red-500 dark:text-white/30"
								onclick={() => void remove(comment.id)}>删除</button
							>
						{/if}
					</header>
					<p class="whitespace-pre-wrap text-sm leading-relaxed text-black/80 dark:text-white/80">
						{comment.content}
					</p>
				</article>
			{/each}
		</div>
	{/if}
</section>
