import { Notice, WorkspaceLeaf, WorkspaceSplit } from 'obsidian';
import type TabGroupsPlugin from './main';
import { t, tCount } from './i18n';
import { internal } from './internal';
import { reopenGroup } from './group-actions';
import { SavedTab, renameSavedTabs, savedTabFile, snapshotLeaf } from './saved-tabs';
import { ChoiceModal, ConfirmModal, GroupSetNameModal } from './ui/group-modals';

// ✨ 그룹 세트: 옵시디언의 작업 공간(Workspaces)처럼, 지금 그룹 구성을 이름 붙여 저장했다가 다시 엽니다.
// 그룹마다 이름·색·접힘 상태와 탭(노트 경로·화면 상태)을 기억합니다. (data.json에 저장)

export interface GroupSetGroup {
    name: string;
    color: string;
    isCollapsed: boolean;
    tabs: SavedTab[];
}

export interface GroupSet {
    name: string;
    groups: GroupSetGroup[];
}

// 💡 지금 그룹들: 열린 그룹은 그 탭들, 숨긴 그룹은 기억한 탭들 (탭이 없는 그룹은 뺌)
export function snapshotGroups(plugin: TabGroupsPlugin): GroupSetGroup[] {
    const groups: GroupSetGroup[] = [];
    plugin.groups.forEach((group, groupId) => {
        const leaves = plugin.groupLeaves(groupId);
        const tabs = leaves.length > 0 ? leaves.map(snapshotLeaf) : group.tabs.map(tab => ({ ...tab, state: tab.state && { ...tab.state } }));
        if (tabs.length > 0) groups.push({ name: group.name, color: group.color, isCollapsed: group.isCollapsed, tabs });
    });
    return groups;
}

// 💡 같은 이름의 세트가 있으면 바꿔 씁니다. 저장한 그룹 수를 돌려줍니다.
export async function saveGroupSet(plugin: TabGroupsPlugin, name: string): Promise<number> {
    const groups = snapshotGroups(plugin);
    plugin.settings.groupSets = [...plugin.settings.groupSets.filter(set => set.name !== name), { name, groups }];
    await plugin.saveSettings();
    return groups.length;
}

// 💡 이름을 물어 지금 그룹들을 세트로 저장 (명령과 설정 화면의 + 버튼이 같이 씀)
export function promptSaveGroupSet(plugin: TabGroupsPlugin) {
    new GroupSetNameModal(plugin.app, async name => {
        const count = await saveGroupSet(plugin, name);
        new Notice(t('notice.setSaved', { name, count: String(count) }));
    }).open();
}

export async function deleteGroupSet(plugin: TabGroupsPlugin, name: string) {
    plugin.settings.groupSets = plugin.settings.groupSets.filter(set => set.name !== name);
    await plugin.saveSettings();
}

// 💡 세트를 지우기 전에 확인 (되돌릴 수 없어서. 그룹 삭제와 같은 확인 창, #113)
export function confirmDeleteGroupSet(plugin: TabGroupsPlugin, name: string) {
    new ConfirmModal(plugin.app, t('confirm.deleteSetTitle'), t('confirm.deleteSetDesc', { name }), t('confirm.delete'), async () => {
        await deleteGroupSet(plugin, name);
        new Notice(t('notice.setDeleted', { name }));
    }).open();
}

// ✨ 세트를 엽니다. 세트의 그룹과 이름이 같은 그룹이 이미 있으면(열렸거나 숨김) 먼저 물어봅니다.
// 합치기: 그 그룹에 아직 없는 탭만 더함 / 바꾸기: 그 그룹을 세트와 똑같이 맞춤(#114) / 다시 열기: 지금처럼 새 그룹으로 엶 / 취소
export function openGroupSetWithPrompt(plugin: TabGroupsPlugin, set: GroupSet) {
    const existing = matchingGroups(plugin, set);
    if (existing.size === 0) {
        void openGroupSet(plugin, set);
        return;
    }
    const names = [...existing.keys()].map(i => `"${set.groups[i]!.name}"`).join(', ');
    new ChoiceModal(plugin.app, t('setOpen.title'), t('setOpen.desc', { name: set.name, groups: names }), [
        { text: t('setOpen.merge'), cta: true, onClick: () => openGroupSet(plugin, set, existing) },
        { text: t('setOpen.replace'), onClick: () => openGroupSet(plugin, set, existing, true) },
        { text: t('setOpen.openAgain'), onClick: () => openGroupSet(plugin, set) },
    ]).open();
}

// 💡 세트의 그룹(순번)마다 이름이 같은 지금 그룹 (이름 없는 그룹은 맞추지 않고, 지금 그룹 하나는 한 번만 짝지음)
function matchingGroups(plugin: TabGroupsPlugin, set: GroupSet): Map<number, string> {
    const matches = new Map<number, string>();
    const used = new Set<string>();
    set.groups.forEach((saved, i) => {
        if (!saved.name) return;
        const match = [...plugin.groups.entries()].find(([id, group]) => group.name === saved.name && !used.has(id));
        if (!match) return;
        matches.set(i, match[0]);
        used.add(match[0]);
    });
    return matches;
}

// 💡 같은 탭인지 (같은 종류의 화면에 같은 노트)
const tabKey = (tab: SavedTab) => `${tab.type}:${savedTabFile(tab) ?? ''}`;

// 💡 세트의 탭 중 그 그룹에 아직 없는 탭만 그룹 끝에 더함. 숨은 그룹은 기억한 탭에 더한 뒤 다시 엶
// replace면 그룹을 세트와 똑같이 맞춤: 색도 세트대로, 세트에 없는 탭(나중에 더한 탭)은 그룹에서 뺌 (닫지 않고 일반 탭으로 남김)
async function mergeIntoGroup(plugin: TabGroupsPlugin, groupId: string, saved: GroupSetGroup, replace: boolean): Promise<{ missing: number; first: WorkspaceLeaf | null }> {
    const group = plugin.groups.get(groupId)!;
    const copy = (tab: SavedTab) => ({ ...tab, state: tab.state && { ...tab.state } });
    if (replace) group.color = saved.color;
    if (plugin.isGroupHidden(groupId)) {
        const have = new Set(group.tabs.map(tabKey));
        if (replace) group.tabs = saved.tabs.map(copy);
        else group.tabs.push(...saved.tabs.filter(tab => !have.has(tabKey(tab))).map(copy));
        await reopenGroup(plugin, groupId);
        return { missing: 0, first: plugin.groupLeaves(groupId)[0] ?? null };
    }

    const workspace = plugin.app.workspace;
    const leaves = plugin.groupLeaves(groupId);
    if (replace) {
        const wanted = new Set(saved.tabs.map(tabKey));
        leaves.filter(leaf => !wanted.has(tabKey(snapshotLeaf(leaf)))).forEach(leaf => plugin.leafGroupMap.delete(leaf));
    }
    const have = new Set(plugin.groupLeaves(groupId).map(leaf => tabKey(snapshotLeaf(leaf))));
    const kept = plugin.groupLeaves(groupId);
    let last: WorkspaceLeaf | null = kept[kept.length - 1] ?? null;
    // 💡 탭이 하나도 없는 그룹이면 지금 탭 묶음 끝에
    const anchor = last ?? workspace.getMostRecentLeaf();
    const parent = anchor ? internal(anchor).parent : null;
    let missing = 0;
    let first: WorkspaceLeaf | null = null;
    for (const tab of saved.tabs) {
        if (have.has(tabKey(tab))) continue;
        const file = savedTabFile(tab);
        if (file && !plugin.app.vault.getAbstractFileByPath(file)) {
            missing++;
            continue;
        }
        const index = parent ? (last ? parent.children.indexOf(last) + 1 : parent.children.length) : 0;
        const leaf = parent
            ? workspace.createLeafInParent(parent as unknown as WorkspaceSplit, index)
            : workspace.getLeaf('tab');
        plugin.leafGroupMap.set(leaf, groupId);
        await leaf.setViewState({ type: tab.type, state: tab.state, active: false });
        have.add(tabKey(tab));
        last = leaf;
        first ??= leaf;
    }
    return { missing, first };
}

// ✨ 세트의 그룹들을 지금 탭 묶음 끝에 새로 엽니다. (지금 있는 그룹은 그대로 둠)
// merge에 든 그룹(세트 안의 순번 → 지금 그룹)은 새로 만들지 않고 그 그룹에 합칩니다. (replace면 세트와 똑같이 맞춤)
// 지워진 노트는 건너뛰고 알려 주며, 저장할 때 접혀 있던 그룹은 연 뒤 다시 접습니다.
export async function openGroupSet(plugin: TabGroupsPlugin, set: GroupSet, merge = new Map<number, string>(), replace = false) {
    const workspace = plugin.app.workspace;
    const anchor = workspace.getMostRecentLeaf();
    const parent = anchor ? internal(anchor).parent : null;

    let missing = 0;
    let first: WorkspaceLeaf | null = null;
    const collapse: string[] = [];
    for (const [i, saved] of set.groups.entries()) {
        const target = merge.get(i);
        if (target) {
            const merged = await mergeIntoGroup(plugin, target, saved, replace);
            missing += merged.missing;
            first ??= merged.first;
            continue;
        }
        const groupId = `group-${Date.now()}-${i}`;
        let opened = 0;
        for (const tab of saved.tabs) {
            const file = savedTabFile(tab);
            if (file && !plugin.app.vault.getAbstractFileByPath(file)) {
                missing++;
                continue;
            }
            if (opened === 0) plugin.groups.set(groupId, { name: saved.name, color: saved.color, leafIds: new Set(), isCollapsed: false, tabs: [] });
            const leaf = parent
                ? workspace.createLeafInParent(parent as unknown as WorkspaceSplit, parent.children.length)
                : workspace.getLeaf('tab');
            plugin.leafGroupMap.set(leaf, groupId);
            await leaf.setViewState({ type: tab.type, state: tab.state, active: false });
            first ??= leaf;
            opened++;
        }
        if (opened > 0 && saved.isCollapsed) collapse.push(groupId);
    }

    if (missing > 0) new Notice(tCount('notice.missingTabs', missing, { count: String(missing) }));
    if (!first) return;
    await plugin.saveSettings();
    plugin.enforcePhysicalSorting();
    workspace.setActiveLeaf(first, { focus: true });
    // 💡 라벨을 누른 것과 같게 접음 (선택된 탭이 그 그룹 안이면 옆 탭으로 옮김)
    for (const groupId of collapse) {
        const group = plugin.groups.get(groupId);
        if (group) await plugin.labels.toggleCollapsed(groupId, group);
    }
}

// 💡 노트·폴더 이름이 바뀌면 세트에 기억한 경로도 따라 바꿉니다. 바뀐 게 있으면 true.
export function renameInGroupSets(plugin: TabGroupsPlugin, oldPath: string, newPath: string): boolean {
    let changed = false;
    plugin.settings.groupSets.forEach(set => set.groups.forEach(group => {
        if (renameSavedTabs(group.tabs, oldPath, newPath)) changed = true;
    }));
    return changed;
}
