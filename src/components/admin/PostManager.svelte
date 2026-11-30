<script lang="ts">
import { marked } from "marked";
import { onMount } from "svelte";

interface PostSummary {
	slug: string;
	title: string;
	published: string;
	updated: string;
	draft: boolean;
	pinned: boolean;
	category: string;
	tags: string[];
	password: boolean;
}

interface PostDetail extends PostSummary {
	body: string;
	description: string;
	image: string;
	author: string;
	passwordHint: string;
	comment: boolean;
}

interface Draft {
	originalSlug: string;
	slug: string;
	title: string;
	description: string;
	published: string;
	image: string;
	author: string;
	category: string;
	tags: string;
	pinned: boolean;
	draft: boolean;
	comment: boolean;
	password: string;
	passwordHint: string;
	body: string;
}

let posts = $state<PostSummary[]>([]);
let loading = $state(true);
let saving = $state(false);
let error = $state("");
let notice = $state("");
let query = $state("");
let draft = $state<Draft | null>(null);
let showPreview = $state(false);

let filtered = $derived(
	posts.filter((post) => {
		const keyword = query.trim().toLowerCase();
		if (!keyword) return true;
		return (
			post.title.toLowerCase().includes(keyword) ||
			post.slug.includes(keyword) ||
			post.category.toLowerCase().includes(keyword)
		);
	}),
);

let previewHtml = $derived.by(() => {
	if (!draft) return "";
	try {
		return marked.parse(draft.body, { async: false }) as string;
	} catch {
		return "";
	}
});

function today(): string {
	return new Date().toISOString().slice(0, 10);
}

function emptyDraft(): Draft {
	return {
		originalSlug: "",
		slug: "",
		title: "",
		description: "",
		published: today(),
		image: "",
		author: "",
		category: "",
		tags: "",
		pinned: false,
		draft: false,
		comment: true,
		password: "",
		passwordHint: "",
		body: "",
	};
}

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

async function loadPosts(): Promise<void> {
	loading = true;
	error = "";
	try {
		const data = await api("/api/admin/posts/");
		posts = (data.posts as PostSummary[]) ?? [];
	} catch (err) {
		error = err instanceof Error ? err.message : "加载文章失败";
	} finally {
		loading = false;
	}
}

async function openPost(slug: string): Promise<void> {
	error = "";
	notice = "";
	try {
		const data = await api(`/api/admin/posts/${encodeURIComponent(slug)}/`);
		const post = data.post as PostDetail;
		draft = {
			originalSlug: post.slug,
			slug: post.slug,
			title: post.title,
			description: post.description ?? "",
			published: post.published,
			image: post.image ?? "",
			author: post.author ?? "",
			category: post.category ?? "",
			tags: (post.tags ?? []).join(", "),
			pinned: post.pinned,
			draft: post.draft,
			comment: post.comment !== false,
			password: "",
			passwordHint: post.passwordHint ?? "",
			body: post.body ?? "",
		};
		showPreview = false;
	} catch (err) {
		error = err instanceof Error ? err.message : "打开文章失败";
	}
}

function newPost(): void {
	draft = emptyDraft();
	showPreview = false;
	error = "";
	notice = "";
}

function closeEditor(): void {
	draft = null;
	error = "";
}

async function save(): Promise<void> {
	if (!draft) return;
	if (!draft.title.trim()) {
		error = "请填写标题";
		return;
	}
	if (!draft.body.trim()) {
		error = "请填写正文";
		return;
	}

	saving = true;
	error = "";
	notice = "";
	try {
		const payload = {
			originalSlug: draft.originalSlug || undefined,
			slug: draft.slug.trim() || undefined,
			title: draft.title.trim(),
			description: draft.description,
			published: draft.published,
			image: draft.image,
			author: draft.author,
			category: draft.category,
			tags: draft.tags
				.split(/[,，]/)
				.map((tag) => tag.trim())
				.filter(Boolean),
			pinned: draft.pinned,
			draft: draft.draft,
			comment: draft.comment,
			password: draft.password,
			passwordHint: draft.passwordHint,
			body: draft.body,
		};
		const data = await api("/api/admin/posts/", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		draft.originalSlug = String(data.slug ?? "");
		draft.slug = String(data.slug ?? "");
		notice =
			data.rebuild === "triggered"
				? "已保存，并触发重新构建（约 1-2 分钟生效）"
				: "已保存。开发环境刷新页面即可看到；生产环境需重新构建。";
		await loadPosts();
	} catch (err) {
		error = err instanceof Error ? err.message : "保存失败";
	} finally {
		saving = false;
	}
}

async function remove(slug: string): Promise<void> {
	if (!window.confirm(`确定删除《${slug}》？文件会移到 data/trash/。`)) {
		return;
	}
	error = "";
	notice = "";
	try {
		const data = await api(`/api/admin/posts/${encodeURIComponent(slug)}/`, {
			method: "DELETE",
		});
		notice =
			data.rebuild === "triggered"
				? "已删除，并触发重新构建"
				: "已删除（文件在 data/trash/）";
		if (draft && draft.originalSlug === slug) {
			draft = null;
		}
		await loadPosts();
	} catch (err) {
		error = err instanceof Error ? err.message : "删除失败";
	}
}

onMount(() => {
	void loadPosts();
});
</script>

<section>
	<div class="admin-head">
		<div>
			<h2 class="admin-title">文章</h2>
			<p class="admin-desc">
				直接写入 src/content/posts；开发环境热更新，生产环境保存后触发重新构建。
			</p>
		</div>
		<div class="editor-actions">
			{#if !draft}
				<button class="btn btn-primary" onclick={newPost}>新建文章</button>
				<button class="btn" onclick={() => void loadPosts()}>刷新</button>
			{:else}
				<button class="btn" onclick={closeEditor}>返回列表</button>
				<button class="btn btn-primary" onclick={() => void save()} disabled={saving}>
					{saving ? "保存中…" : "保存"}
				</button>
			{/if}
		</div>
	</div>

	{#if error}
		<div class="alert alert-error">{error}</div>
	{/if}
	{#if notice}
		<div class="alert alert-success">{notice}</div>
	{/if}

	{#if draft}
		<div class="editor-grid">
			<div class="admin-card">
				<label class="field">
					<span class="field-label">标题</span>
					<input
						class="input"
						bind:value={draft.title}
						placeholder="文章标题"
					/>
				</label>

				<div class="row" style="margin-bottom: 12px">
					<button
						class="btn btn-sm"
						class:btn-primary={!showPreview}
						onclick={() => (showPreview = false)}>编辑</button
					>
					<button
						class="btn btn-sm"
						class:btn-primary={showPreview}
						onclick={() => (showPreview = true)}>预览</button
					>
					<span class="spacer"></span>
					<span class="hint">{draft.body.length} 字符</span>
				</div>

				{#if showPreview}
					<div class="preview">{@html previewHtml}</div>
				{:else}
					<label class="field" style="margin-bottom: 0">
						<span class="field-label">正文（Markdown）</span>
						<textarea
							class="textarea"
							style="min-height: 460px"
							bind:value={draft.body}
							placeholder="支持本站全部 Markdown 语法：代码块、公式、Mermaid、Callout…"
						></textarea>
					</label>
				{/if}
			</div>

			<div class="editor-side">
				<div class="admin-card">
					<h3 class="admin-card-title">发布</h3>
					<p class="admin-card-desc">别名留空时按标题自动生成拼音。</p>

					<label class="field">
						<span class="field-label">别名（slug）</span>
						<input
							class="input"
							bind:value={draft.slug}
							placeholder="留空自动生成"
						/>
					</label>

					<label class="field">
						<span class="field-label">发布日期</span>
						<input class="input" type="date" bind:value={draft.published} />
					</label>

					<label class="field">
						<span class="field-label">分类</span>
						<input class="input" bind:value={draft.category} placeholder="如：技术" />
					</label>

					<label class="field">
						<span class="field-label">标签（逗号分隔）</span>
						<input class="input" bind:value={draft.tags} placeholder="Astro, 后端" />
					</label>

					<label class="checkbox-row">
						<input type="checkbox" bind:checked={draft.draft} />
						<span>存为草稿（生产环境不显示）</span>
					</label>
					<label class="checkbox-row">
						<input type="checkbox" bind:checked={draft.pinned} />
						<span>置顶</span>
					</label>
					<label class="checkbox-row">
						<input type="checkbox" bind:checked={draft.comment} />
						<span>允许评论</span>
					</label>
				</div>

				<div class="admin-card">
					<h3 class="admin-card-title">摘要与封面</h3>
					<label class="field">
						<span class="field-label">摘要</span>
						<textarea
							class="textarea"
							style="min-height: 90px; font-family: inherit"
							bind:value={draft.description}
							placeholder="留空则自动截取正文"
						></textarea>
					</label>
					<label class="field">
						<span class="field-label">封面图</span>
						<input
							class="input"
							bind:value={draft.image}
							placeholder="assets/images/... 或 /public 路径"
						/>
					</label>
					<label class="field" style="margin-bottom: 0">
						<span class="field-label">作者</span>
						<input class="input" bind:value={draft.author} placeholder="留空使用站点默认" />
					</label>
				</div>

				<div class="admin-card">
					<h3 class="admin-card-title">加密（可选）</h3>
					<p class="admin-card-desc">
						留空表示公开。填写后文章内容会在构建期加密。
					</p>
					<label class="field">
						<span class="field-label">访问密码</span>
						<input class="input" bind:value={draft.password} />
					</label>
					<label class="field" style="margin-bottom: 0">
						<span class="field-label">密码提示</span>
						<input class="input" bind:value={draft.passwordHint} />
					</label>
				</div>

				{#if draft.originalSlug}
					<button
						class="btn btn-danger btn-block"
						onclick={() => void remove(draft?.originalSlug ?? "")}>删除这篇文章</button
					>
				{/if}
			</div>
		</div>
	{:else}
		<div class="admin-card">
			<div class="row" style="margin-bottom: 14px">
				<input
					class="input"
					style="max-width: 280px"
					bind:value={query}
					placeholder="搜索标题、别名或分类"
				/>
				<span class="spacer"></span>
				<span class="hint">{filtered.length} / {posts.length} 篇</span>
			</div>

			{#if loading}
				<div class="empty">加载中…</div>
			{:else if filtered.length === 0}
				<div class="empty">还没有文章，点右上角「新建文章」开始。</div>
			{:else}
				<div class="list">
					{#each filtered as post (post.slug)}
						<div class="list-row">
							<div class="list-main">
								<div class="list-title">{post.title}</div>
								<div class="list-meta">
									<span>{post.published}</span>
									<span class="mono">{post.slug}</span>
									{#if post.category}
										<span class="badge">{post.category}</span>
									{/if}
									{#each post.tags.slice(0, 3) as tag (tag)}
										<span class="badge">#{tag}</span>
									{/each}
									{#if post.draft}
										<span class="badge badge-warn">草稿</span>
									{/if}
									{#if post.pinned}
										<span class="badge badge-primary">置顶</span>
									{/if}
									{#if post.password}
										<span class="badge badge-danger">加密</span>
									{/if}
								</div>
							</div>
							<div class="list-actions">
								<a class="btn btn-sm" href={`/posts/${post.slug}/`} target="_blank" rel="noreferrer"
									>查看</a
								>
								<button class="btn btn-sm" onclick={() => void openPost(post.slug)}>编辑</button>
								<button
									class="btn btn-sm btn-danger"
									onclick={() => void remove(post.slug)}>删除</button
								>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</section>
