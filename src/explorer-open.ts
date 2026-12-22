import { WorkspaceLeaf } from 'obsidian';
import type TabGroupsPlugin from './main';

// ✨ 파일 탐색기에서 노트를 클릭했을 때, 그 노트가 접힌 그룹의 숨은 탭에 이미 열려 있으면
// 지금 탭에 같은 노트를 또 여는 대신 그룹을 펼치고 그 탭으로 이동합니다.
// 그룹 탭 잠금이나 "노트가 열린 그룹 탭으로 가기" 설정이 켜져 있으면 보이는 그룹 탭에 열려 있어도 그 탭으로 갑니다.
// (같은 노트가 두 탭에 열리지 않게. 잠금은 새 탭을, 잠금이 없으면 옵시디언이 보던 탭에 또 엶, #110)
// (Ctrl·Shift·Alt 등 보조키를 누른 클릭은 새 탭·분할 등 옵시디언 기본 동작에 맡김)
export function registerExplorerOpen(plugin: TabGroupsPlugin) {
    const onClick = (e: MouseEvent) => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        const item = (e.target as HTMLElement).closest?.<HTMLElement>('.nav-file-title');
        const path = item?.getAttribute('data-path');
        if (!path) return;

        const leaf = findGroupedLeafWithFile(plugin, path);
        if (!leaf || leaf === plugin.app.workspace.getMostRecentLeaf(plugin.app.workspace.rootSplit)) return;

        // 💡 옵시디언 탐색기보다 먼저(capture) 받아 기본 열기를 막습니다.
        e.preventDefault();
        e.stopPropagation();
        void revealLeaf(plugin, leaf);
    };

    // 💡 창마다 받습니다: 파일 탐색기는 팝아웃 창에도 열 수 있고, 그 창의 클릭은 그 창의 document로만 옴
    const listening = new WeakSet<Document>();
    const listen = (doc: Document) => {
        if (listening.has(doc)) return;
        listening.add(doc);
        plugin.registerDomEvent(doc, 'click', onClick, { capture: true });
    };
    plugin.windowDocuments().forEach(listen);
    plugin.registerEvent(plugin.app.workspace.on('window-open', win => listen(win.doc)));
    plugin.app.workspace.onLayoutReady(() => plugin.windowDocuments().forEach(listen));
}

// 💡 본문 영역에서 이 노트를 연 그룹 탭: 접힌 그룹에 숨은 탭, 잠금이나 설정이 켜져 있으면 보이는 그룹 탭도
function findGroupedLeafWithFile(plugin: TabGroupsPlugin, path: string): WorkspaceLeaf | null {
    const anyGrouped = plugin.settings.lockGroupedTabs || plugin.settings.goToGroupedTab;
    let found: WorkspaceLeaf | null = null;
    plugin.app.workspace.iterateRootLeaves(leaf => {
        const file = (leaf.view as { file?: { path: string } | null }).file;
        if (found || file?.path !== path) return;
        if (plugin.isLeafHidden(leaf) || (anyGrouped && plugin.leafGroupMap.has(leaf))) found = leaf;
    });
    return found;
}

// 💡 그룹을 먼저 펼친 뒤 활성화합니다. (활성화를 먼저 하면 한 칸 이동으로 오인해 건너뛸 수 있음)
async function revealLeaf(plugin: TabGroupsPlugin, leaf: WorkspaceLeaf) {
    const groupId = plugin.leafGroupMap.get(leaf);
    const group = groupId ? plugin.groups.get(groupId) : undefined;
    if (group) group.isCollapsed = false;
    plugin.enforcePhysicalSorting();
    plugin.app.workspace.setActiveLeaf(leaf, { focus: true });
    await plugin.saveSettings();
}
