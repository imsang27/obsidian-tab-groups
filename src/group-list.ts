import { ItemView, Menu, WorkspaceLeaf } from 'obsidian';
import type TabGroupsPlugin from './main';
import { t } from './i18n';
import { openEditGroup, reopenGroup } from './group-actions';
import { setGroupColor } from './group-style';

// ✨ 그룹 목록 (#109): 설정에서 고른 곳에 그룹을 모아 보여 줍니다.
// - 리본 버튼: 왼쪽 아이콘 줄의 버튼을 누르면 그룹 목록 메뉴
// - 사이드바 패널: 파일 탐색기처럼 사이드바 탭으로 늘 보이는 목록
// 그룹을 고르면 그 그룹의 첫 탭으로 갑니다. (접힌 그룹은 펼치고, 숨은 그룹은 다시 엶)
export const GROUP_LIST_VIEW = 'tab-groups-list';
export const GROUP_LIST_MODES = ['ribbon', 'off', 'panel'] as const;
export type GroupListMode = typeof GROUP_LIST_MODES[number];

interface GroupEntry {
    id: string;
    name: string;
    color: string;
    count: number;
    hidden: boolean;
}

export class GroupList {
    private ribbonEl: HTMLElement | null = null;

    constructor(private plugin: TabGroupsPlugin) {}

    register() {
        const plugin = this.plugin;
        plugin.registerView(GROUP_LIST_VIEW, leaf => new GroupListView(leaf, this));
        // 💡 리본 버튼은 켤 때만 만들 수 있어서 늘 만들어 두고, 설정에 따라 보이거나 숨깁니다.
        this.ribbonEl = plugin.addRibbonIcon('layers', t('groupList.title'), evt => this.showMenu(evt));
        this.ribbonEl.addClass('tab-group-list-ribbon');
        this.ribbonEl.toggle(plugin.settings.groupList === 'ribbon');
        plugin.app.workspace.onLayoutReady(() => { void this.apply(); });
    }

    // 💡 설정이 바뀌면 리본 버튼을 보이거나 숨기고, 사이드바 패널을 열거나 닫습니다.
    async apply() {
        const mode = this.plugin.settings.groupList;
        this.ribbonEl?.toggle(mode === 'ribbon');
        const workspace = this.plugin.app.workspace;
        const leaves = workspace.getLeavesOfType(GROUP_LIST_VIEW);
        if (mode === 'panel' && leaves.length === 0) await workspace.ensureSideLeaf(GROUP_LIST_VIEW, 'left', { active: false, reveal: false });
        if (mode !== 'panel') leaves.forEach(leaf => leaf.detach());
    }

    // 💡 그룹이 바뀌면 열린 패널을 다시 그림
    refresh() {
        this.plugin.app.workspace.getLeavesOfType(GROUP_LIST_VIEW).forEach(leaf => {
            if (leaf.view instanceof GroupListView) leaf.view.render();
        });
    }

    entries(): GroupEntry[] {
        const plugin = this.plugin;
        return [...plugin.groups.entries()].map(([id, group]) => {
            const hidden = plugin.isGroupHidden(id);
            return {
                id,
                name: group.name || t('group.unnamed'),
                color: group.color,
                count: hidden ? group.tabs.length : plugin.groupLeaves(id).length,
                hidden,
            };
        });
    }

    // 💡 그룹으로 가기: 숨은 그룹은 다시 열고, 접힌 그룹은 펼친 뒤 첫 탭을 고릅니다.
    async goTo(groupId: string) {
        const plugin = this.plugin;
        const group = plugin.groups.get(groupId);
        if (!group) return;
        if (plugin.isGroupHidden(groupId)) {
            await reopenGroup(plugin, groupId);
            return;
        }
        if (group.isCollapsed) await plugin.labels.toggleCollapsed(groupId, group);
        const first = plugin.groupLeaves(groupId)[0];
        if (first) plugin.app.workspace.setActiveLeaf(first, { focus: true });
    }

    editGroup(groupId: string) {
        openEditGroup(this.plugin, groupId);
    }

    private showMenu(evt: MouseEvent) {
        const menu = new Menu();
        const entries = this.entries();
        if (entries.length === 0) menu.addItem(item => item.setTitle(t('groupList.empty')).setDisabled(true));
        entries.forEach(entry => menu.addItem(item => item
            .setTitle(`${entry.name} · ${entry.hidden ? t('groupList.hidden') : entry.count}`)
            .setIcon(entry.hidden ? 'eye-off' : 'layers')
            .onClick(() => { void this.goTo(entry.id); })));
        menu.showAtMouseEvent(evt);
    }
}

class GroupListView extends ItemView {
    constructor(leaf: WorkspaceLeaf, private list: GroupList) {
        super(leaf);
    }

    getViewType() {
        return GROUP_LIST_VIEW;
    }

    getDisplayText() {
        return t('groupList.title');
    }

    getIcon() {
        return 'layers';
    }

    async onOpen() {
        this.render();
    }

    // 💡 그룹마다 한 줄: 색 점, 이름, 탭 수 (숨은 그룹은 "숨김"). 누르면 그 그룹으로, 우클릭하면 그룹 창
    render() {
        const el = this.contentEl;
        el.empty();
        el.addClass('tab-group-list');
        const entries = this.list.entries();
        if (entries.length === 0) {
            el.createDiv({ cls: 'pane-empty', text: t('groupList.empty') });
            return;
        }
        entries.forEach(entry => {
            const row = el.createDiv({ cls: 'tree-item-self is-clickable tab-group-list-item' });
            row.toggleClass('is-hidden-group', entry.hidden);
            row.setAttribute('data-group-id', entry.id);
            setGroupColor(row, entry.color);
            row.createSpan({ cls: 'tab-group-list-dot' });
            row.createDiv({ cls: 'tree-item-inner', text: entry.name });
            row.createDiv({ cls: 'tree-item-flair-outer' }).createSpan({ cls: 'tree-item-flair', text: entry.hidden ? t('groupList.hidden') : String(entry.count) });
            row.addEventListener('click', () => { void this.list.goTo(entry.id); });
            row.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                this.list.editGroup(entry.id);
            });
        });
    }
}
