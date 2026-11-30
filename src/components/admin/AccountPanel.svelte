<script lang="ts">
interface Props {
	user: {
		username: string;
		displayName: string;
		email: string;
		role: string;
		createdAt: string;
	};
}

let { user }: Props = $props();

let currentPassword = $state("");
let newPassword = $state("");
let loading = $state(false);
let error = $state("");
let notice = $state("");

async function changePassword(): Promise<void> {
	loading = true;
	error = "";
	notice = "";
	try {
		const response = await fetch("/api/auth/change-password/", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ currentPassword, newPassword }),
		});
		const data = (await response.json().catch(() => ({}))) as Record<
			string,
			unknown
		>;
		if (!response.ok || data.ok === false) {
			throw new Error(typeof data.error === "string" ? data.error : "修改失败");
		}
		notice = "密码已更新，请重新登录。";
		currentPassword = "";
		newPassword = "";
	} catch (err) {
		error = err instanceof Error ? err.message : "修改失败";
	} finally {
		loading = false;
	}
}
</script>

<section>
	<div class="admin-head">
		<div>
			<h2 class="admin-title">账号</h2>
			<p class="admin-desc">当前登录状态与密码管理。</p>
		</div>
	</div>

	{#if error}
		<div class="alert alert-error">{error}</div>
	{/if}
	{#if notice}
		<div class="alert alert-success">{notice}</div>
	{/if}

	<div class="admin-grid">
		<div class="admin-card">
			<h3 class="admin-card-title">当前账号</h3>
			<div class="list-meta" style="margin-top: 10px; gap: 10px">
				<span class="badge" class:badge-primary={user.role === "admin"}>
					{user.role === "admin" ? "管理员" : "读者"}
				</span>
				<span class="mono">@{user.username}</span>
			</div>
			<p class="hint" style="margin-top: 12px">
				昵称：{user.displayName}<br />
				邮箱：{user.email || "未填写"}<br />
				注册时间：{user.createdAt.slice(0, 10)}
			</p>
		</div>

		<div class="admin-card">
			<h3 class="admin-card-title">修改密码</h3>
			<p class="admin-card-desc">修改后所有设备上的旧会话都会失效。</p>
			<label class="field">
				<span class="field-label">当前密码</span>
				<input
					class="input"
					type="password"
					bind:value={currentPassword}
					autocomplete="current-password"
				/>
			</label>
			<label class="field">
				<span class="field-label">新密码</span>
				<input
					class="input"
					type="password"
					bind:value={newPassword}
					autocomplete="new-password"
				/>
			</label>
			<button
				class="btn btn-primary"
				onclick={() => void changePassword()}
				disabled={loading || !currentPassword || !newPassword}
			>
				{loading ? "提交中…" : "更新密码"}
			</button>
		</div>
	</div>
</section>
