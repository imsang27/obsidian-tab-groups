import { $, browser, expect } from '@wdio/globals';
import { Key } from 'webdriverio';
import { addToGroup, choose, clickButton, createGroup, groupCount, label, resetWorkspace, runCommand, titles, waitForMembers } from '../helpers';

// 💡 휴지통 (#113): 지운 그룹을 보관했다가 명령이나 설정에서 되살림
// 시작: [Work] Alpha Beta | Gamma Delta
describe('trash', function () {
    beforeEach(async function () {
        await resetWorkspace();
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await waitForMembers('Work', ['Alpha', 'Beta']);
    });

    type Trashed = { id: string; name: string; tabs: unknown[] };
    const trash = () => browser.executeObsidian(({ plugins }) => (plugins.tabGroups as unknown as { settings: { trash: Trashed[] } }).settings.trash.map(entry => ({ name: entry.name, tabs: entry.tabs.length })));

    async function deleteWork() {
        await label('Work').click({ button: 'right' });
        await clickButton('Delete group');
        await clickButton('Delete');
        await browser.waitUntil(async () => (await groupCount()) === 0, { timeoutMsg: 'the group stayed' });
    }

    it('moves a deleted group to the trash and restores it with the command', async function () {
        await deleteWork();
        expect(await trash()).toEqual([{ name: 'Work', tabs: 2 }]);
        // 💡 닫힌 탭은 잠깐 줄어들며 사라지므로 기다림
        await browser.waitUntil(async () => (await titles()).join() === 'Gamma,Delta', { timeoutMsg: `tabs: ${(await titles()).join()}` });

        await runCommand('Tab Groups: Restore a deleted group from the trash');
        await choose('Work');
        await waitForMembers('Work', ['Alpha', 'Beta']);
        expect(await trash()).toEqual([]);

        // 💡 되살린 뒤 닫은 탭 다시 열기를 눌러도 같은 탭이 또 열리지 않음
        await browser.keys([Key.Ctrl, Key.Shift, 't']);
        await browser.pause(500);
        expect((await titles()).filter(title => title === 'Alpha')).toHaveLength(1);
    });

    it('takes the group out of the trash when Undo close tab brings it back', async function () {
        await deleteWork();
        expect(await trash()).toHaveLength(1);

        await browser.keys([Key.Ctrl, Key.Shift, 't']);
        await waitForMembers('Work', ['Alpha', 'Beta']);
        await browser.waitUntil(async () => (await trash()).length === 0, { timeoutMsg: 'the group stayed in the trash' });
    });

    it('keeps the remembered tabs of a deleted hidden group', async function () {
        await label('Work').click({ button: 'right' });
        await clickButton('Hide group');
        await browser.waitUntil(async () => !(await titles()).includes('Alpha'), { timeoutMsg: 'the group tabs stayed open' });
        await browser.executeObsidian(async ({ plugins }) => {
            const plugin = plugins.tabGroups as unknown as { groups: Map<string, { name: string }>; deleteGroup(id: string): Promise<void> };
            const id = [...plugin.groups.entries()].find(([, group]) => group.name === 'Work')![0];
            await plugin.deleteGroup(id);
        });
        expect(await trash()).toEqual([{ name: 'Work', tabs: 2 }]);

        await runCommand('Tab Groups: Restore a deleted group from the trash');
        await choose('Work');
        await waitForMembers('Work', ['Alpha', 'Beta']);
    });

    // 💡 탭이 하나면 "1 tabs"가 아니라 "1 tab"
    it('says "1 tab" for a group with one tab', async function () {
        await createGroup('Gamma', 'Solo');
        await label('Solo').click({ button: 'right' });
        await clickButton('Delete group');
        await expect($('.modal')).toHaveText(expect.stringContaining('Close 1 open tab and move the group "Solo" to the trash?'));
        await clickButton('Delete');
        await browser.waitUntil(async () => (await groupCount()) === 1, { timeoutMsg: 'the group stayed' });

        await runCommand('Tab Groups: Restore a deleted group from the trash');
        await expect($('.prompt .suggestion-item')).toHaveText(expect.stringContaining('Solo (1 tab · deleted'));
        await browser.keys('Escape');
    });

    it('doesn\'t keep a group with no tabs', async function () {
        await browser.executeObsidian(async ({ plugins }) => {
            const plugin = plugins.tabGroups as unknown as { groups: Map<string, unknown>; deleteGroup(id: string): Promise<void> };
            plugin.groups.set('group-empty', { name: 'Empty', color: '#e03131', leafIds: new Set(), isCollapsed: false, tabs: [] });
            await plugin.deleteGroup('group-empty');
        });
        expect(await trash()).toEqual([]);
    });
});
