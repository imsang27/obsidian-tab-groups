import { FileView, Notice, WorkspaceLeaf, WorkspaceSplit } from 'obsidian';
import { t, tCount } from './i18n';
import { internal } from './internal';
import { savedTabFile } from './saved-tabs';
import type TabGroupsPlugin from './main';
import { ConfirmModal, CreateGroupModal, EditGroupModal } from './ui/group-modals';
import { PRESET_COLORS } from './ui/color-palette';

// ✨ 탭 메뉴·명령어·라벨이 함께 쓰는 그룹 동작 (결과는 바로 data.json에 저장하고 탭 바를 다시 정리)

// 💡 새 그룹 만들기 창을 열고, 만들면 그 탭(들)을 새 그룹에 넣습니다.
// 설정에서 이름·색 제안을 켜면 (첫) 탭 노트의 폴더 이름과 그 이름에서 정한 색을 미리 채웁니다.
export function createGroupWith(plugin: TabGroupsPlugin, leaf: WorkspaceLeaf | WorkspaceLeaf[]) {
    const leaves = Array.isArray(leaf) ? leaf : [leaf];
    const name = plugin.settings.suggestGroupName && leaves[0] ? folderName(leaves[0]) : '';
    const color = name ? suggestedColor(plugin, name) : plugin.nextGroupColor();
    new CreateGroupModal(plugin.app, color, async (groupName, color) => {
        newGroup(plugin, groupName, color, leaves);
        await plugin.saveSettings();
        plugin.enforcePhysicalSorting();
    }, name).open();
}

// 💡 탭 노트가 있는 폴더 이름 (보관함 맨 위의 노트나 노트가 아닌 탭은 빈 이름)
function folderName(leaf: WorkspaceLeaf): string {
    const folder = leaf.view instanceof FileView ? leaf.view.file?.parent : null;
    return folder && !folder.isRoot() ? folder.name : '';
}

// 💡 이름마다 늘 같은 기본 색 (같은 폴더면 같은 색). 다른 그룹이 이미 쓰면 아직 안 쓴 색
function suggestedColor(plugin: TabGroupsPlugin, name: string): string {
    let hash = 0;
    for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    const color = PRESET_COLORS[hash % PRESET_COLORS.length]!;
    const used = [...plugin.groups.values()].some(group => group.color.toLowerCase() === color.toLowerCase());
    return used ? plugin.nextGroupColor() : color;
}

function newGroup(plugin: TabGroupsPlugin, name: string, color: string, leaves: WorkspaceLeaf[]): string {
    // 💡 한 번에 여러 그룹을 만들어도 ID가 겹치지 않게 순번을 붙임
    const groupId = `group-${Date.now()}-${plugin.groups.size}`;
    plugin.groups.set(groupId, { name, color, leafIds: new Set(), isCollapsed: false, tabs: [] });
    leaves.forEach(leaf => plugin.leafGroupMap.set(leaf, groupId));
    return groupId;
}

// 💡 leaf가 있는 탭 묶음에서 그룹에 들지 않은 탭들 (탭 바 순서)
export function ungroupedTabs(plugin: TabGroupsPlugin, leaf: WorkspaceLeaf): WorkspaceLeaf[] {
    const children = (leaf as unknown as { parent?: { children?: WorkspaceLeaf[] } }).parent?.children ?? [];
    return children.filter(child => !plugin.leafGroupMap.get(child));
}

// ✨ 폴더별로 그룹 만들기: 그룹에 들지 않은 노트 탭을 폴더마다 묶습니다. (같은 폴더의 탭이 2개 이상일 때만)
// 이름은 폴더 이름(보관함 맨 위 폴더는 보관함 이름), 색은 아직 안 쓴 색부터. 만든 그룹 수를 돌려줍니다.
export async function groupByFolder(plugin: TabGroupsPlugin, leaves: WorkspaceLeaf[]): Promise<number> {
    const byFolder = new Map<string, { name: string; leaves: WorkspaceLeaf[] }>();
    for (const leaf of leaves) {
        const folder = leaf.view instanceof FileView ? leaf.view.file?.parent : null;
        if (!folder) continue;
        const entry = byFolder.get(folder.path) ?? { name: folder.isRoot() ? plugin.app.vault.getName() : folder.name, leaves: [] };
        entry.leaves.push(leaf);
        byFolder.set(folder.path, entry);
    }
    const folders = [...byFolder.values()].filter(entry => entry.leaves.length >= 2);
    folders.forEach(entry => newGroup(plugin, entry.name, plugin.nextGroupColor(), entry.leaves));
    if (folders.length > 0) {
        await plugin.saveSettings();
        plugin.enforcePhysicalSorting();
    }
    return folders.length;
}

// 💡 탭을 그룹에 넣습니다. (접힌 그룹이면 펼쳐서 넣은 탭이 보이게)
export async function addToGroup(plugin: TabGroupsPlugin, leaf: WorkspaceLeaf, groupId: string) {
    const groupData = plugin.groups.get(groupId);
    if (!groupData) return;
    plugin.leafGroupMap.set(leaf, groupId);
    groupData.isCollapsed = false;
    await plugin.saveSettings();
    plugin.enforcePhysicalSorting();
}

export async function removeFromGroup(plugin: TabGroupsPlugin, leaf: WorkspaceLeaf) {
    plugin.leafGroupMap.delete(leaf);
    await plugin.saveSettings();
    plugin.enforcePhysicalSorting();
}

// 💡 그룹 관리 창 (이름·색 바꾸기, 닫기·삭제·해제). 라벨 우클릭과 명령어가 같이 씁니다.
export function openEditGroup(plugin: TabGroupsPlugin, groupId: string) {
    const groupData = plugin.groups.get(groupId);
    if (!groupData) return;
    new EditGroupModal(
        plugin.app,
        groupData.name,
        groupData.color,
        async (newName, newColor) => {
            groupData.name = newName;
            groupData.color = newColor;
            await plugin.saveSettings();
            plugin.enforcePhysicalSorting();
        },
        (action) => plugin.labels.applyAction(groupId, action),
    ).open();
}

// 💡 그룹 삭제 전 확인 (열린 탭이 있으면 탭도 닫힌다는 걸 알림). 열린 탭이 없으면 바로 지웁니다.
export function confirmDeleteGroup(plugin: TabGroupsPlugin, groupId: string, onDeleted?: () => void) {
    const groupData = plugin.groups.get(groupId);
    if (!groupData) return;
    const remove = async () => {
        await plugin.deleteGroup(groupId);
        onDeleted?.();
    };
    const name = groupData.name || t('group.unnamed');
    const count = plugin.groupLeaves(groupId).length;
    // 💡 숨긴 그룹은 열린 탭은 없어도 기억한 탭이 있어서, 지우면 그 목록을 잃음: 이때도 물어봄 (#113)
    const remembered = count === 0 ? groupData.tabs.length : 0;
    if (count === 0 && remembered === 0) {
        void remove(); // 💡 빈 그룹은 잃을 게 없어서 바로 지움
        return;
    }
    const desc = count > 0
        ? tCount('confirm.deleteDesc', count, { name, count: String(count) })
        : tCount('confirm.deleteHiddenDesc', remembered, { name, count: String(remembered) });
    new ConfirmModal(plugin.app, t('confirm.deleteTitle'), desc, t('confirm.delete'), remove).open();
}

// 💡 숨은 그룹 다시 열기: 기억한 탭들을 지금 탭 바 끝에 원래 순서대로 열고, 같은 그룹으로 묶어 펼칩니다.
// 지워진 노트는 건너뛰고 알림으로 알려 줍니다.
export async function reopenGroup(plugin: TabGroupsPlugin, groupId: string) {
    const groupData = plugin.groups.get(groupId);
    if (!groupData || groupData.tabs.length === 0) return;
    // 💡 숨길 때 닫힌 탭들이 닫은 탭 다시 열기로 또 열리지 않게
    plugin.reopen.forget(groupId, { dropUndo: true });
    const workspace = plugin.app.workspace;
    const anchor = workspace.getMostRecentLeaf();
    const parent = anchor ? internal(anchor).parent : null;

    const opened: WorkspaceLeaf[] = [];
    let missing = 0;
    for (const tab of groupData.tabs) {
        const file = savedTabFile(tab);
        if (file && !plugin.app.vault.getAbstractFileByPath(file)) {
            missing++;
            continue;
        }
        const leaf = parent
            ? workspace.createLeafInParent(parent as unknown as WorkspaceSplit, parent.children.length)
            : workspace.getLeaf('tab');
        plugin.leafGroupMap.set(leaf, groupId);
        await leaf.setViewState({ type: tab.type, state: tab.state, active: false });
        opened.push(leaf);
    }

    if (missing > 0) new Notice(tCount('notice.missingTabs', missing, { count: String(missing) }));
    if (opened.length === 0) return;
    groupData.isCollapsed = false;
    await plugin.saveSettings();
    plugin.enforcePhysicalSorting();
    workspace.setActiveLeaf(opened[0]!, { focus: true });
}

// ✨ 그룹 끝에 새 탭을 열고 그 탭을 그룹에 넣습니다. (접힌 그룹이면 펼침) 열었으면 true
export async function newTabInGroup(plugin: TabGroupsPlugin, groupId: string): Promise<boolean> {
    const groupData = plugin.groups.get(groupId);
    const leaves = plugin.groupLeaves(groupId);
    const last = leaves[leaves.length - 1];
    const parent = last ? internal(last).parent : null;
    if (!groupData || !last || !parent) return false;
    const leaf = plugin.app.workspace.createLeafInParent(parent as unknown as WorkspaceSplit, parent.children.indexOf(last) + 1);
    plugin.leafGroupMap.set(leaf, groupId);
    groupData.isCollapsed = false;
    await plugin.saveSettings();
    plugin.enforcePhysicalSorting();
    plugin.app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;
}

// ✨ 그룹을 탭째로 새 창(팝아웃)으로 옮깁니다. 새 창이 처음 만든 빈 탭은 닫고, 접힌 그룹이면 펼침
export async function moveGroupToNewWindow(plugin: TabGroupsPlugin, groupId: string) {
    const groupData = plugin.groups.get(groupId);
    const leaves = plugin.groupLeaves(groupId);
    if (!groupData || leaves.length === 0) return;
    const workspace = plugin.app.workspace;
    const blank = workspace.openPopoutLeaf();
    const target = internal(blank).parent;
    if (!target) return;
    for (const leaf of leaves) {
        internal(leaf).parent?.removeChild(leaf);
        target.insertChild(target.children.length, leaf);
    }
    blank.detach();
    groupData.isCollapsed = false;
    await plugin.saveSettings();
    plugin.enforcePhysicalSorting();
    workspace.setActiveLeaf(leaves[0]!, { focus: true });
}
