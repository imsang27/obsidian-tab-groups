import { WorkspaceLeaf } from 'obsidian';

// 💡 옵시디언 비공개 API 중 그룹 관리 모듈들(main·group-layout·group-labels·group-drop)이 쓰는 부분만 타입으로 정의
export interface InternalTabs {
    children: WorkspaceLeaf[];
    currentTab?: number;
    removeChild(leaf: WorkspaceLeaf): void;
    insertChild(index: number, leaf: WorkspaceLeaf): void;
}
export interface InternalLeaf {
    id: string;
    parent: InternalTabs | null;
    tabHeaderEl?: HTMLElement;
    containerEl: HTMLElement;
}
export const internal = (leaf: WorkspaceLeaf) => leaf as unknown as InternalLeaf;

// 💡 탭 묶음의 탭 순서를 바꿉니다. 옵시디언은 탭 머리 목록(tabHeaderEls)을 탭 목록과 같은 순서로 따로 두고,
// 탭 머리를 누르면 그 목록에서의 자리로 탭을 고르므로 둘을 함께 바꿔야 합니다. (안 그러면 옆 탭이 열림, #124)
export function setTabOrder(parent: InternalTabs, order: WorkspaceLeaf[]) {
    const active = parent.children[parent.currentTab ?? -1];
    parent.children = order;
    const tabs = parent as InternalTabs & { tabHeaderEls?: HTMLElement[] };
    if (Array.isArray(tabs.tabHeaderEls)) {
        const headers = order.map(leaf => internal(leaf).tabHeaderEl);
        if (headers.every(el => el)) tabs.tabHeaderEls = headers as HTMLElement[];
    }
    if (active && order.includes(active) && parent.currentTab !== undefined) parent.currentTab = order.indexOf(active);
}
