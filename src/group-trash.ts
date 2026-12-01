import { App, FuzzySuggestModal, Notice } from 'obsidian';
import type TabGroupsPlugin from './main';
import { t, tCount } from './i18n';
import { reopenGroup } from './group-actions';
import { snapshotLeaf } from './saved-tabs';
import { ConfirmModal } from './ui/group-modals';
import { TrashedGroup, addToTrash, pruneTrash } from './group-trash-rules';

// ✨ 휴지통 (#113): 지운 그룹을 이름·색·탭과 함께 잠시 보관했다가 되살립니다. (설정 화면과 명령)
// 보관 규칙은 group-trash-rules.ts. 탭이 하나도 없던 그룹은 잃을 게 없어서 넣지 않습니다.
export class GroupTrash {
    constructor(private plugin: TabGroupsPlugin) {}

    // 💡 켤 때 오래된 것을 비움
    register() {
        this.plugin.app.workspace.onLayoutReady(() => {
            if (this.prune()) void this.plugin.saveSettings();
        });
    }

    get entries(): TrashedGroup[] {
        return this.plugin.settings.trash;
    }

    // 💡 그룹을 지우기 직전에 불림 (열린 탭이 있으면 그 탭들, 숨긴 그룹이면 기억한 탭들)
    add(groupId: string) {
        const plugin = this.plugin;
        const group = plugin.groups.get(groupId);
        if (!group) return;
        const leaves = plugin.groupLeaves(groupId);
        const tabs = leaves.length > 0 ? leaves.map(snapshotLeaf) : group.tabs.map(tab => ({ ...tab, state: tab.state && { ...tab.state } }));
        if (tabs.length === 0) return;
        plugin.settings.trash = addToTrash(plugin.settings.trash, { id: groupId, name: group.name, color: group.color, tabs, deletedAt: Date.now() }, Date.now());
    }

    // 💡 오래된 것을 비움. 바뀐 게 있으면 true
    prune(): boolean {
        const before = this.plugin.settings.trash.length;
        this.plugin.settings.trash = pruneTrash(this.plugin.settings.trash, Date.now());
        return this.plugin.settings.trash.length !== before;
    }

    // 💡 휴지통에서 뺌 (닫은 탭 다시 열기로 그룹이 돌아왔을 때도 불림). 뺀 게 있으면 true
    remove(id: string): boolean {
        const before = this.plugin.settings.trash.length;
        this.plugin.settings.trash = this.plugin.settings.trash.filter(entry => entry.id !== id);
        return this.plugin.settings.trash.length !== before;
    }

    // 💡 되살리기: 같은 ID·이름·색으로 그룹을 만들고 탭들을 지금 탭 묶음 끝에 엶 (숨긴 그룹 다시 열기와 같음)
    async restore(id: string) {
        const plugin = this.plugin;
        const entry = this.entries.find(item => item.id === id);
        if (!entry) return;
        this.remove(id);
        const groupId = plugin.groups.has(entry.id) ? `group-${Date.now()}` : entry.id;
        plugin.groups.set(groupId, { name: entry.name, color: entry.color, leafIds: new Set(), isCollapsed: false, tabs: entry.tabs });
        await reopenGroup(plugin, groupId);
        await plugin.saveSettings();
        new Notice(t('notice.trashRestored', { name: entry.name || t('group.unnamed') }));
    }

    // 💡 휴지통에서 완전히 지우기 (되돌릴 수 없어서 확인)
    confirmDeleteForever(id: string, onDone?: () => void) {
        const entry = this.entries.find(item => item.id === id);
        if (!entry) return;
        new ConfirmModal(this.plugin.app, t('confirm.deleteForeverTitle'), t('confirm.deleteForeverDesc', { name: entry.name || t('group.unnamed') }), t('confirm.delete'), async () => {
            this.remove(id);
            await this.plugin.saveSettings();
            onDone?.();
        }).open();
    }

    confirmEmpty(onDone?: () => void) {
        const count = this.entries.length;
        if (count === 0) return;
        new ConfirmModal(this.plugin.app, t('settings.emptyTrash'), tCount('confirm.emptyTrashDesc', count, { count: String(count) }), t('confirm.delete'), async () => {
            this.plugin.settings.trash = [];
            await this.plugin.saveSettings();
            onDone?.();
        }).open();
    }

    // 💡 설정·명령에 보일 설명: "탭 3개 · 2시간 전 삭제" (시간은 옵시디언 언어로)
    summary(entry: TrashedGroup): string {
        // 💡 옵시디언이 전역에 두는 moment (옵시디언 언어로 "2시간 전" 등)
        const moment = (window as unknown as { moment: (time: number) => { fromNow(): string } }).moment;
        return tCount('settings.trashSummary', entry.tabs.length, { tabs: String(entry.tabs.length), time: moment(entry.deletedAt).fromNow() });
    }
}

// 💡 명령: 휴지통의 그룹 고르기
export class TrashSuggestModal extends FuzzySuggestModal<TrashedGroup> {
    constructor(app: App, private trash: GroupTrash) {
        super(app);
        this.setPlaceholder(t('command.chooseTrashed'));
    }

    getItems() {
        return this.trash.entries;
    }

    getItemText(entry: TrashedGroup) {
        return `${entry.name || t('group.unnamed')} (${this.trash.summary(entry)})`;
    }

    onChooseItem(entry: TrashedGroup) {
        void this.trash.restore(entry.id);
    }
}
