import type { LanguageSetting } from './i18n';
import type { GroupStyle } from './group-style';
import type { SavedTab } from './saved-tabs';
import type { GroupSet } from './group-sets';
import type { TrashedGroup } from './group-trash-rules';
import type { GroupListMode } from './group-list';

// ✨ 플러그인이 data.json에 저장할 데이터의 형태를 정의
export interface SavedGroupData {
	id: string;
	name: string;
	color: string;
	isCollapsed: boolean;
	// 💡 그룹에 속한 탭(Leaf)의 고유 ID 목록
	savedTabs: string[];
	// 💡 그룹이 기억하는 탭 목록 (숨긴 그룹을 다시 열 때 씀. 1.4 이하 데이터에는 없음)
	tabs?: SavedTab[];
}

export const LABEL_TAB_COUNTS = ['off', 'collapsed', 'all'] as const;
export type LabelTabCount = typeof LABEL_TAB_COUNTS[number];

export interface TabGroupsSettings {
	savedGroups: SavedGroupData[];
	// 💡 화면 문구 언어 (auto: 옵시디언 언어를 따라감)
	language: LanguageSetting;
	// 💡 그룹 표시 모양 (underline: 그룹 탭 아래 색 밑줄, classic: 위쪽 색 줄과 옅은 배경)
	groupStyle: GroupStyle;
	// 💡 그룹 라벨에 탭 개수를 보일지 (off: 안 보임, collapsed: 접힌 그룹만, all: 모든 그룹)
	labelTabCount: LabelTabCount;
	// 💡 그룹의 마지막 탭을 닫으면 그룹도 지울지 (끄면 탭이 없어도 그룹을 남겨 다시 쓸 수 있음)
	removeEmptyGroups: boolean;
	// 💡 그룹 탭에서 연 노트가 그 탭을 바꾸지 않고 새 탭에 열리게 할지 (탭을 고정하지는 않음)
	lockGroupedTabs: boolean;
	// 💡 그룹 탭을 보고 있을 때 연 새 탭을 그 그룹에 넣을지 (#111)
	openInGroup: boolean;
	// 💡 탐색기에서 누른 노트가 이미 그룹 탭에 열려 있으면 그 탭으로 갈지 (잠금이 켜져 있으면 늘 감, #110)
	goToGroupedTab: boolean;
	// 💡 그룹 밖 탭도 닫은 탭 다시 열기로 원래 자리에 열지 (끄면 옵시디언 기본대로 맨 오른쪽. 그룹 탭은 늘 그 그룹으로)
	reopenInPlace: boolean;
	// 💡 새 그룹 창에 탭 노트의 폴더 이름과 그 이름에서 정한 색을 미리 채울지
	suggestGroupName: boolean;
	// 💡 탭 우클릭 메뉴의 그룹 항목을 하위 메뉴 하나("탭 그룹 ▸")로 묶을지 (끄면 메뉴에 바로 나열)
	tabMenuSubmenu: boolean;
	// 💡 그룹 목록을 보여 줄 곳 (ribbon: 왼쪽 리본 버튼의 메뉴, off: 안 보임, panel: 사이드바 패널)
	groupList: GroupListMode;
	// 💡 이름 붙여 저장해 둔 그룹 구성 (명령으로 저장·열기·삭제)
	groupSets: GroupSet[];
	// 💡 휴지통: 지운 그룹 (새것이 앞, 최근 15개·7일까지)
	trash: TrashedGroup[];
}

export const DEFAULT_SETTINGS: TabGroupsSettings = {
	savedGroups: [],
	language: 'auto',
	groupStyle: 'underline',
	labelTabCount: 'off',
	removeEmptyGroups: false,
	lockGroupedTabs: false,
	openInGroup: false,
	goToGroupedTab: false,
	reopenInPlace: true,
	suggestGroupName: false,
	tabMenuSubmenu: false,
	groupList: 'off',
	groupSets: [],
	trash: [],
};
