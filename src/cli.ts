import { CliData, requireApiVersion } from 'obsidian';
import type TabGroupsPlugin from './main';
import { newTabInGroup } from './group-actions';

// ✨ 옵시디언 CLI(1.12.2부터) 명령: 그룹 관리 창의 "그룹에 새 탭"을 그룹 이름으로 실행합니다.
//   obsidian tab-groups:new-tab group=Work
// 💡 CLI의 도움말·출력은 옵시디언 CLI처럼 영어로 둡니다. (명령줄에서 쓰는 말이라 앱 언어 설정을 따르지 않음)
export function registerCli(plugin: TabGroupsPlugin) {
    // 💡 버전 확인을 if 안에 둠: 커뮤니티 검토는 앞에서 return하는 확인을 알아보지 못함 (1.21.0에서 오류로 잡힘)
    if (requireApiVersion('1.12.2')) {
        plugin.registerCliHandler('tab-groups:new-tab', 'Open a new tab at the end of a tab group', {
            group: { value: '<name>', description: 'Name of the group', required: true },
        }, params => cliNewTab(plugin, params));
    }
}

// 💡 결과는 한 줄 문장으로 돌려줌 (CLI가 그대로 출력)
export async function cliNewTab(plugin: TabGroupsPlugin, params: CliData): Promise<string> {
    const name = params.group?.trim();
    if (!name || name === 'true') return 'Give the group name, for example: group=Work';
    const ids = [...plugin.groups.entries()].filter(([, group]) => group.name === name).map(([id]) => id);
    if (ids.length === 0) {
        const names = [...new Set([...plugin.groups.values()].map(group => group.name).filter(Boolean))];
        return `No group named "${name}".` + (names.length > 0 ? ` Groups: ${names.join(', ')}` : '');
    }
    if (ids.length > 1) return `${ids.length} groups are named "${name}". Rename one to tell them apart.`;
    const groupId = ids[0]!;
    if (plugin.isGroupHidden(groupId)) return `The group "${name}" is hidden. Reopen it first.`;
    if (!(await newTabInGroup(plugin, groupId))) return `Couldn't open a new tab in "${name}".`;
    return `Opened a new tab in "${name}".`;
}
