import { navBarConfig, siteConfig } from "@/config";
import type { NavBarLink } from "@/types/navBarConfig";
import { resolveNavbarLinks } from "@/utils/navbar-i18n";

/** 解析导航栏链接：按 siteConfig.pages 过滤 + i18n 名称解析。Navbar 与 NavMenuPanel 共用。 */
export function resolveNavMenuLinks(): NavBarLink[] {
	const pages = siteConfig.pages;

	function isPageEnabled(link: NavBarLink): boolean {
		if (!link.pageKey) return true;
		return pages[link.pageKey as keyof typeof pages] !== false;
	}

	function filterLinks(link: NavBarLink): NavBarLink | null {
		// 叶子节点：只看自己的页面开关
		if (!link.children || link.children.length === 0) {
			return isPageEnabled(link) ? link : null;
		}

		// 递归过滤：分组内部同样可能有被关掉的页面
		const filteredChildren = link.children
			.map(filterLinks)
			.filter((child): child is NavBarLink => child !== null);

		if (filteredChildren.length === 0) return null;

		// 分组标题不可点击，不能顶替父级升成一级菜单
		if (link.group) {
			return { ...link, children: filteredChildren };
		}

		// 只剩一个子项时把它提上来，省掉无意义的一层
		if (filteredChildren.length === 1 && !filteredChildren[0].group) {
			return filteredChildren[0];
		}

		return { ...link, children: filteredChildren };
	}

	return resolveNavbarLinks(
		navBarConfig.links
			.map(filterLinks)
			.filter((link): link is NavBarLink => link !== null),
	);
}
