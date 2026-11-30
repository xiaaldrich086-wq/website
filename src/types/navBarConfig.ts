export type NavBarLink = {
	name: string;
	url: string;
	external?: boolean;
	icon?: string; // 菜单项图标
	children?: NavBarLink[]; // 支持子菜单
	pageKey?: string;
	/**
	 * 分组标题：只在下拉面板 / 移动端抽屉里作为一组条目的标签，本身不可点击。
	 * 它的 children 是组内条目，渲染时与其它分组之间用分隔线隔开。
	 * 例如「作品」下的「项目」分组：项目分组里放音乐可视化、键盘钢琴、全部项目。
	 */
	group?: boolean;
};

export enum NavBarSearchMethod {
	PageFind = 0,
}

export type NavBarSearchConfig = {
	method: NavBarSearchMethod;
};

export type NavBarConfig = {
	links: NavBarLink[];
};
