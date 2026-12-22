import { Plugin, WorkspaceLeaf, WorkspaceWindow, debounce } from 'obsidian';
import { TabGroupsSettings, DEFAULT_SETTINGS } from './settings';
import { TabDragController } from './tab-drag';
import { GroupDragController } from './group-drag';
import { GroupDropHandler } from './group-drop';
import { GroupLabels } from './group-labels';
import { StackedTabs } from './stacked-tabs';
import { StackedGroupDrop } from './stacked-drag';
import { StackedTabDrag } from './stacked-tab-drag';
import { GroupLayout, SortingOptions } from './group-layout';
import { GroupLock } from './group-lock';
import { GroupTrash } from './group-trash';
import { GroupList } from './group-list';
import { TabMoveTracker } from './tab-move';
import { registerHiddenTabSkip } from './hidden-tab-skip';
import { registerHiddenTabActivation } from './hidden-tab-activate';
import { registerExplorerOpen } from './explorer-open';
import { registerTabMenu } from './tab-menu';
import { registerCommands, registerGroupSetCommands } from './commands';
import { registerCli } from './cli';
import { setLanguage } from './i18n';
import { internal } from './internal';
import { TabGroupsSettingTab } from './settings-tab';
import { renameInGroupSets } from './group-sets';
import { VerticalTabsCompat } from './vertical-tabs';
import { VerticalTabsDrag } from './vertical-tabs-drag';
import { PRESET_COLORS } from './ui/color-palette';
import { GroupStyle, applyGroupStyle } from './group-style';
import { SavedTab, renameSavedTabs } from './saved-tabs';
import { ReopenClosedTabs } from './reopen-closed';

export interface TabGroupData {
    name: string;
    color: string;
    leafIds: Set<string>;
    isCollapsed: boolean;
    // 💡 그룹이 기억하는 탭 목록 (탭이 모두 닫혀 숨은 그룹을 다시 열 때 씀)
    tabs: SavedTab[];
}

// ✨ 플러그인 본체: 그룹 데이터(그룹 목록, 탭 → 그룹 매핑)와 저장, 수명 주기를 맡고,
// 기능은 각 모듈(탭 메뉴, 라벨, 정렬, 드래그·드롭, 탭 이동 추적 등)에 나눠 둡니다.
export default class TabGroupsPlugin extends Plugin {
    settings: TabGroupsSettings = { ...DEFAULT_SETTINGS }; // ✨ 셋팅 변수 추가
    groups: Map<string, TabGroupData> = new Map();
    leafGroupMap: WeakMap<WorkspaceLeaf, string> = new WeakMap();

    // 💡 지금 끌고 있는 그룹 (드래그 이벤트의 getData는 보안 정책에 막혀서 직접 기억)
    draggingGroupId: string | null = null;

    // ✨ 탭 하나 드래그(플레이스홀더·드롭) 담당
    tabDrag: TabDragController = new TabDragController(this);
    // ✨ 그룹(라벨) 드래그의 플레이스홀더 담당
    groupDrag: GroupDragController = new GroupDragController();
    // ✨ 그룹(라벨) 드롭 처리(재배치·다른 창으로 병합·창 분할) 담당
    groupDrop: GroupDropHandler = new GroupDropHandler(this);
    stackedDrop: StackedGroupDrop = new StackedGroupDrop(this);
    stackedTabDrag: StackedTabDrag = new StackedTabDrag(this);
    // ✨ 그룹 라벨(접기·관리 창·끌기) 담당
    labels: GroupLabels = new GroupLabels(this);
    // ✨ 쌓인 탭 모드의 라벨·접힘·탭 모으기 담당
    stacked: StackedTabs = new StackedTabs(this);
    // ✨ 탭 바 정렬과 감시자 담당
    layout: GroupLayout = new GroupLayout(this);

    // ✨ 그룹 탭 잠금(고정) 담당
    lock: GroupLock = new GroupLock(this);

    // ✨ 지운 그룹을 잠시 보관하는 휴지통
    trash: GroupTrash = new GroupTrash(this);
    // ✨ 그룹 목록 (리본 버튼 메뉴 또는 사이드바 패널)
    groupList: GroupList = new GroupList(this);

    // ✨ Vertical Tabs 플러그인의 세로 탭 목록에 그룹 표시
    verticalTabs: VerticalTabsCompat = new VerticalTabsCompat(this);
    verticalTabsDrag: VerticalTabsDrag = new VerticalTabsDrag(this);

    // ✨ 단축키·다른 플러그인으로 탭을 옮겼을 때의 그룹 편입·이탈 담당
    tabMoves: TabMoveTracker = new TabMoveTracker(this);

    // ✨ 닫은 탭 다시 열기(Ctrl+Shift+T)로 연 탭을 원래 그룹에 되돌리기 담당
    reopen: ReopenClosedTabs = new ReopenClosedTabs(this);

    // 💡 설정 화면 (그룹이 바뀌면 목록을 다시 받아 둠)
    settingTab: TabGroupsSettingTab | null = null;

    // 💡 onunload가 불렸는지 (비동기 onload가 끝나기 전에 꺼질 수 있음)
    unloaded = false;

    async onload() {
        // ✨ 1. 플러그인이 켜질 때 가장 먼저 데이터를 불러옵니다.
        await this.loadSettings();
        // 🚨 불러오는 사이 꺼졌으면(hot-reload와 plugin:reload가 겹칠 때 등) 여기서 멈춥니다.
        // 꺼진 뒤에 감시자·이벤트를 달면 아무도 떼지 않아, 새로 켜진 인스턴스의 감시자와
        // 서로의 DOM 정렬에 끝없이 반응하며 옵시디언이 멈춥니다.
        if (this.unloaded) return;

        // 👇 옵시디언 화면이 다 켜진 직후에 실행되는 곳
        this.app.workspace.onLayoutReady(() => {
            if (this.unloaded) return;
            this.applyGroupStyle();
            this.restoreTabsFromSettings(); // ✨ 탭 매핑 먼저 완벽하게 복구하고!
            this.layout.setupObservers();   // 감시자 달고
            this.enforcePhysicalSorting();  // 화면 정렬!
        });

        this.registerEvent(
            this.app.workspace.on('layout-change', () => {
                this.layout.setupObservers();
                this.enforcePhysicalSorting();
                this.settingTab?.updateGroups(); // 💡 탭을 닫아 그룹이 숨겨지는 등 목록 내용이 바뀌었을 수 있음
                this.groupList.refresh();
            }),
        );

        // ✨ 그룹 탭에서 다른 노트를 열면 그룹이 기억하는 탭 목록도 갱신 (잦은 저장을 막으려고 모아서)
        const syncSavedTabs = debounce(() => {
            if (this.layout.updateSavedTabs()) void this.saveSettings();
        }, 1000, true);
        this.registerEvent(this.app.workspace.on('file-open', () => syncSavedTabs()));

        // ✨ 노트·폴더 이름이 바뀌면 숨긴 그룹이 기억한 경로도 따라 바꿈
        this.registerEvent(
            this.app.vault.on('rename', (file, oldPath) => {
                let changed = false;
                this.groups.forEach(group => { if (renameSavedTabs(group.tabs, oldPath, file.path)) changed = true; });
                if (renameInGroupSets(this, oldPath, file.path)) changed = true;
                if (changed) void this.saveSettings();
            }),
        );

        // ✨ 새로 연 창(팝업)에도 그룹 표시 모양을 적용
        this.registerEvent(
            this.app.workspace.on('window-open', (win: WorkspaceWindow) => applyGroupStyle(win.doc, this.settings.groupStyle)),
        );

        this.lock.register();
        this.trash.register();
        this.groupList.register();
        this.groupDrop.register();
        this.tabDrag.register();
        this.verticalTabsDrag.register();
        this.labels.register();

        // ✨ Ctrl+Tab 등으로 탭을 순환할 때 접힌 그룹의 탭은 번쩍임 없이 건너뜀
        registerHiddenTabSkip(this);
        // ✨ 숨은 탭이 활성화되면 건너뛰거나(옆 탭 이동) 그룹을 펼침(직접 열기)
        registerHiddenTabActivation(this);

        // ✨ 탐색기에서 연 노트가 접힌 그룹에 이미 열려 있으면 그 탭으로 이동
        registerExplorerOpen(this);

        // ✨ 탭 우클릭 메뉴의 그룹 항목
        registerTabMenu(this);

        // ✨ 명령 팔레트·단축키용 명령어
        registerCommands(this);
        registerGroupSetCommands(this);
        // ✨ 옵시디언 CLI 명령 (1.12.2부터)
        registerCli(this);

        this.settingTab = new TabGroupsSettingTab(this.app, this);
        this.addSettingTab(this.settingTab);
    }

    // ✨ 2. 데이터 불러오기 함수
    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<TabGroupsSettings>);
        setLanguage(this.settings.language);

        // 불러온 데이터를 바탕으로 this.groups 메모리에 세팅
        this.settings.savedGroups.forEach(g => {
            this.groups.set(g.id, {
                name: g.name,
                color: g.color,
                isCollapsed: g.isCollapsed,
                tabs: g.tabs ?? [],
                leafIds: new Set(), // 💡 탭 매핑(복구)은 다음 단계에서 구현!
            });
        });
    }

    // ✨ 4. 저장된 데이터와 현재 열려있는 탭을 대조해서 복구하는 함수
    restoreTabsFromSettings() {
        this.settings.savedGroups.forEach(savedGroup => {
            const tabs = savedGroup.savedTabs || [];

            this.app.workspace.iterateAllLeaves(leaf => {
                // 💡 켜진 탭의 ID가 저장소에 기록되어 있다면 그 그룹으로 쏙!
                if (tabs.includes(internal(leaf).id)) {
                    this.leafGroupMap.set(leaf, savedGroup.id);
                }
            });
        });
    }

    // ✨ 3. 데이터 저장하기 함수 (고도화됨)
    async saveSettings() {
        this.settings.savedGroups = [];

        this.groups.forEach((groupData, groupId) => {
            // 💡 현재 이 그룹에 속한 탭(Leaf)들의 고유 ID를 수집합니다.
            const tabsInGroup = this.groupLeaves(groupId).map(leaf => internal(leaf).id);

            this.settings.savedGroups.push({
                id: groupId,
                name: groupData.name,
                color: groupData.color,
                isCollapsed: groupData.isCollapsed,
                savedTabs: tabsInGroup, // ✨ 수집한 탭 ID들을 저장소에 배열로 기록!
                tabs: groupData.tabs,
            });
        });
        await this.saveData(this.settings);
        this.settingTab?.updateGroups();
        this.groupList.refresh();
    }

    // 💡 탭 바를 다시 정리합니다. (여러 모듈이 그룹을 바꾼 뒤 부름. 실제 작업은 group-layout.ts)
    enforcePhysicalSorting(options: SortingOptions = {}) {
        this.layout.enforcePhysicalSorting(options);
    }

    // 💡 그룹 표시 모양을 메인 창과 열린 팝업 창 모두에 적용합니다. (style이 null이면 걷어 냄)
    applyGroupStyle(style: GroupStyle | null = this.settings.groupStyle) {
        this.windowDocuments().forEach(doc => applyGroupStyle(doc, style));
    }

    // 💡 메인 창의 body. 끄는 동안의 신호(is-dragging-tab 등)를 여기에 답니다.
    // 메인 창 body의 클래스는 옵시디언이 열린 팝아웃 창 body에도 똑같이 달아 주므로 팝아웃 창에서도 통합니다. (popout.e2e)
    get mainBody(): HTMLElement {
        return this.app.workspace.containerEl.doc.body;
    }

    // 💡 메인 창과 열린 팝아웃 창의 document 전부 (팝아웃 창에는 탭이 하나 이상 있어서 탭에서 찾음)
    windowDocuments(): Document[] {
        const docs = new Set<Document>([this.app.workspace.containerEl.doc]);
        this.app.workspace.iterateAllLeaves(leaf => docs.add(leaf.view.containerEl.doc));
        return [...docs];
    }

    // 💡 모든 탭 바(메인 창 + 팝업 창). document만 뒤지면 팝업 창의 탭 바를 놓치므로 탭에서 거꾸로 찾습니다.
    tabContainers(): HTMLElement[] {
        const containers = new Set<HTMLElement>();
        this.app.workspace.iterateAllLeaves(leaf => {
            const container = internal(leaf).tabHeaderEl?.parentElement;
            if (container?.classList.contains('workspace-tab-header-container-inner')) containers.add(container);
        });
        return [...containers];
    }

    // 💡 그룹에 속한 탭들
    groupLeaves(groupId: string): WorkspaceLeaf[] {
        const leaves: WorkspaceLeaf[] = [];
        this.app.workspace.iterateAllLeaves(leaf => {
            if (this.leafGroupMap.get(leaf) === groupId) leaves.push(leaf);
        });
        return leaves;
    }

    findLeafFromHeader(headerEl: Element): WorkspaceLeaf | null {
        let targetLeaf: WorkspaceLeaf | null = null;
        this.app.workspace.iterateAllLeaves((leaf) => {
            if (internal(leaf).tabHeaderEl === headerEl) {
                targetLeaf = leaf;
            }
        });
        return targetLeaf;
    }

    // 💡 새 그룹의 기본 색: 아직 다른 그룹이 쓰지 않은 팔레트 색 (모두 쓰였으면 첫 색)
    nextGroupColor(): string {
        const used = new Set([...this.groups.values()].map(g => g.color.toLowerCase()));
        return PRESET_COLORS.find(c => !used.has(c.toLowerCase())) ?? PRESET_COLORS[0]!;
    }

    // 💡 그룹 해제 (크롬과 같음): 탭은 일반 탭으로 남기고 그룹 정보를 지웁니다.
    async ungroupGroup(groupId: string) {
        this.reopen.forget(groupId);
        this.groupLeaves(groupId).forEach(leaf => this.leafGroupMap.delete(leaf));
        this.groups.delete(groupId);
        await this.saveSettings();
        this.enforcePhysicalSorting();
    }

    // 💡 그룹 삭제 (크롬과 같음): 그룹의 탭을 모두 닫고 그룹 정보도 지웁니다.
    // 크롬처럼 닫은 탭 다시 열기(Ctrl+Shift+T)로 되살릴 수 있습니다. (열린 탭이 없던 그룹은 되살리지 않음)
    // 휴지통에도 넣어, 나중에 설정이나 명령으로 되살릴 수 있습니다. (#113)
    async deleteGroup(groupId: string) {
        this.trash.add(groupId);
        const leaves = this.groupLeaves(groupId);
        if (leaves.length > 0) this.reopen.rememberGroupClose(groupId);
        else this.reopen.forget(groupId);
        leaves.forEach(leaf => this.leafGroupMap.delete(leaf));
        this.groups.delete(groupId);
        leaves.forEach(leaf => leaf.detach());
        await this.saveSettings();
        this.enforcePhysicalSorting();
    }

    // 💡 그룹 숨기기 (크롬과 같음): 그룹의 탭을 닫되 그룹과 탭 목록은 남겨, 나중에 다시 열 수 있게 합니다.
    async hideGroup(groupId: string) {
        const leaves = this.groupLeaves(groupId);
        this.reopen.rememberGroupClose(groupId);
        this.layout.prepareHide(groupId);
        leaves.forEach(leaf => this.leafGroupMap.delete(leaf));
        leaves.forEach(leaf => leaf.detach());
        await this.saveSettings();
        this.enforcePhysicalSorting();
    }

    // 💡 숨은 그룹: 열린 탭은 없고 다시 열 탭 목록만 남은 그룹
    isGroupHidden(groupId: string): boolean {
        const group = this.groups.get(groupId);
        return !!group && group.tabs.length > 0 && this.groupLeaves(groupId).length === 0;
    }

    isGroupExpanded(groupId: string): boolean {
        return this.groups.get(groupId)?.isCollapsed === false;
    }

    // 💡 접힌 그룹에 속해 탭 바에서 숨겨진 탭인지
    isLeafHidden(leaf: WorkspaceLeaf): boolean {
        const groupId = this.leafGroupMap.get(leaf);
        return !!groupId && this.groups.get(groupId)?.isCollapsed === true;
    }

    onunload() {
        this.unloaded = true;

        this.lock.release();
        this.tabDrag.unload();
        this.groupDrag.finish();
        this.stackedDrop.clear();
        this.stackedTabDrag.finish();
        this.layout.disconnectObservers();
        this.labels.removeAll();
        this.stacked.unload();
        this.verticalTabsDrag.finish();
        this.verticalTabs.unload();
        // 🚨탭 헤더를 원래 모습으로 되돌립니다. (그대로 두면 끈 뒤에도 접힌 그룹의 탭이 숨겨진 채 남음)
        this.layout.clearAllHeaders();
        this.applyGroupStyle(null);
        this.mainBody.removeClasses(['is-dragging-tab', 'is-dragging-tab-in-tab-bar', 'is-dragging-tab-group']);
    }
}
