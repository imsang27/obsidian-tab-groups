import type { SavedTab } from './saved-tabs';

// ✨ 휴지통 규칙 (#113): 지운 그룹을 최근 15개까지, 지운 지 7일까지 보관합니다. (둘 중 먼저 닿는 쪽)
// 옵시디언 없이 시험할 수 있게 순수 함수만 둡니다. (tests/group-trash-rules.test.ts)

export interface TrashedGroup {
    // 💡 지우기 전 그룹 ID (되살릴 때 그대로 써서 닫은 탭 다시 열기와 겹치지 않게)
    id: string;
    name: string;
    color: string;
    tabs: SavedTab[];
    // 💡 지운 때 (밀리초)
    deletedAt: number;
}

export const TRASH_MAX = 15;
export const TRASH_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

// 💡 새것이 앞. 7일이 지난 것은 빼고, 남은 것 중 앞의 15개만
export function pruneTrash(entries: TrashedGroup[], now: number): TrashedGroup[] {
    const oldest = now - TRASH_DAYS * DAY;
    return entries.filter(entry => entry.deletedAt > oldest).slice(0, TRASH_MAX);
}

// 💡 휴지통 맨 앞에 넣음. 같은 ID가 이미 있으면 그것은 빼고 (다시 지운 그룹은 하나만)
export function addToTrash(entries: TrashedGroup[], entry: TrashedGroup, now: number): TrashedGroup[] {
    return pruneTrash([entry, ...entries.filter(old => old.id !== entry.id)], now);
}
