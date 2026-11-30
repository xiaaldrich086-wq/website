<script lang="ts">
type Mode = "login" | "register" | "forgot" | "reset";

interface Props {
	initialMode?: Mode;
	next?: string;
	resetToken?: string;
}

let { initialMode = "login", next = "/", resetToken = "" }: Props = $props();

let mode = $state<Mode>(resetToken ? "reset" : initialMode);
let login = $state("");
let email = $state("");
let username = $state("");
let displayName = $state("");
let password = $state("");
let newPassword = $state("");
let loading = $state(false);
let error = $state("");
let message = $state("");
let devResetUrl = $state("");

function switchMode(target: Mode): void {
	mode = target;
	error = "";
	message = "";
}

async function requestJson(
	url: string,
	payload: unknown,
): Promise<Record<string, unknown>> {
	const response = await fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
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

async function handleSubmit(event: SubmitEvent): Promise<void> {
	event.preventDefault();
	loading = true;
	error = "";
	message = "";

	try {
		if (mode === "login") {
			const data = await requestJson("/api/auth/login/", {
				login: login.trim(),
				password,
			});
			const user = data.user as { role?: string } | undefined;
			window.location.href = user?.role === "admin" ? "/admin/" : next || "/";
			return;
		}

		if (mode === "register") {
			await requestJson("/api/auth/register/", {
				username: username.trim(),
				email: email.trim(),
				displayName: displayName.trim(),
				password,
			});
			window.location.href = "/";
			return;
		}

		if (mode === "forgot") {
			const data = await requestJson("/api/auth/forgot-password/", {
				login: login.trim(),
			});
			message =
				typeof data.message === "string"
					? data.message
					: "如果账号存在，重置链接已生成。";
			devResetUrl =
				typeof data.devResetUrl === "string" ? data.devResetUrl : "";
			return;
		}

		await requestJson("/api/auth/reset-password/", {
			token: resetToken,
			password: newPassword,
		});
		message = "密码已更新，请使用新密码登录。";
		mode = "login";
	} catch (err) {
		error = err instanceof Error ? err.message : "请求失败，请稍后再试";
	} finally {
		loading = false;
	}
}
</script>

<div class="auth-card">
	<div class="auth-brand">
		<span class="auth-brand-dot"></span>
		<span>站点后台</span>
	</div>
	<p class="auth-subtitle">
		{#if mode === "login"}
			管理员与读者共用此入口，登录后自动进入对应界面。
		{:else if mode === "register"}
			注册一个读者账号，可用于评论与留言。
		{:else if mode === "forgot"}
			填写注册时的用户名或邮箱，系统会生成一次性重置链接。
		{:else}
			设置一个新密码，重置后所有旧会话将失效。
		{/if}
	</p>

	{#if mode === "login" || mode === "register"}
		<div class="auth-tabs">
			<button
				type="button"
				class:active={mode === "login"}
				onclick={() => switchMode("login")}>登录</button
			>
			<button
				type="button"
				class:active={mode === "register"}
				onclick={() => switchMode("register")}>注册读者</button
			>
		</div>
	{/if}

	{#if error}
		<div class="alert alert-error">{error}</div>
	{/if}
	{#if message}
		<div class="alert alert-success">
			{message}
			{#if devResetUrl}
				<div style="margin-top: 6px">
					<a href={devResetUrl}>点此打开重置链接</a>
					<div class="hint" style="margin-top: 4px">
						仅开发环境显示；生产环境请查看 data/mail-outbox/ 或服务端日志。
					</div>
				</div>
			{/if}
		</div>
	{/if}

	<form onsubmit={handleSubmit}>
		{#if mode === "login"}
			<label class="field">
				<span class="field-label">用户名或邮箱</span>
				<input
					class="input"
					bind:value={login}
					autocomplete="username"
					placeholder="admin"
					required
				/>
			</label>
			<label class="field">
				<span class="field-label">密码</span>
				<input
					class="input"
					type="password"
					bind:value={password}
					autocomplete="current-password"
					placeholder="至少 8 位"
					required
				/>
			</label>
			<button class="btn btn-primary btn-block" type="submit" disabled={loading}>
				{loading ? "登录中…" : "登录"}
			</button>
			<div class="auth-footnote">
				<button
					class="link-button"
					type="button"
					onclick={() => switchMode("forgot")}>忘记密码？</button
				>
				<span style="margin: 0 8px; color: var(--admin-faint)">·</span>
				<a href="/">返回博客</a>
			</div>
		{:else if mode === "register"}
			<label class="field">
				<span class="field-label">用户名</span>
				<input
					class="input"
					bind:value={username}
					autocomplete="username"
					placeholder="3-20 位中文、字母、数字或下划线"
					required
				/>
			</label>
			<label class="field">
				<span class="field-label">昵称（可选）</span>
				<input
					class="input"
					bind:value={displayName}
					autocomplete="nickname"
					placeholder="评论里显示的名字"
				/>
			</label>
			<label class="field">
				<span class="field-label">邮箱（可选，用于找回密码）</span>
				<input
					class="input"
					type="email"
					bind:value={email}
					autocomplete="email"
					placeholder="you@example.com"
				/>
			</label>
			<label class="field">
				<span class="field-label">密码</span>
				<input
					class="input"
					type="password"
					bind:value={password}
					autocomplete="new-password"
					placeholder="至少 8 位"
					required
				/>
			</label>
			<button class="btn btn-primary btn-block" type="submit" disabled={loading}>
				{loading ? "创建中…" : "注册并登录"}
			</button>
			<div class="auth-footnote">
				注册即表示你同意本站的评论规范
			</div>
		{:else if mode === "forgot"}
			<label class="field">
				<span class="field-label">用户名或邮箱</span>
				<input
					class="input"
					bind:value={login}
					autocomplete="username"
					placeholder="admin"
					required
				/>
			</label>
			<button class="btn btn-primary btn-block" type="submit" disabled={loading}>
				{loading ? "生成中…" : "生成重置链接"}
			</button>
			<div class="auth-footnote">
				<button
					class="link-button"
					type="button"
					onclick={() => switchMode("login")}>返回登录</button
				>
			</div>
		{:else}
			<label class="field">
				<span class="field-label">新密码</span>
				<input
					class="input"
					type="password"
					bind:value={newPassword}
					autocomplete="new-password"
					placeholder="至少 8 位"
					required
				/>
			</label>
			<button class="btn btn-primary btn-block" type="submit" disabled={loading}>
				{loading ? "提交中…" : "重置密码"}
			</button>
			<div class="auth-footnote">
				<button
					class="link-button"
					type="button"
					onclick={() => switchMode("login")}>返回登录</button
				>
			</div>
		{/if}
	</form>
</div>
