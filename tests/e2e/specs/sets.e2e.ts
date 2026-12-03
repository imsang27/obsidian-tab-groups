import { $, $$, browser, expect } from '@wdio/globals';
import { Key } from 'webdriverio';
import { addToGroup, choose, clickButton, createGroup, groupCount, label, members, resetWorkspace, runCommand, tab, tabs, titles, waitForMembers, selectTab } from '../helpers';

// 💡 그룹 세트: 그룹 구성을 이름 붙여 저장했다가 다시 엽니다.
// 시작: [Work] Alpha Beta | [Play] Gamma | Delta
describe('group sets', function () {
    beforeEach(async function () {
        await resetWorkspace();
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await createGroup('Gamma', 'Play');
    });

    async function saveSet(name: string) {
        await runCommand('Tab Groups: Save the current groups as a set');
        const input = $('.modal input[type="text"]');
        await input.waitForDisplayed();
        await browser.keys(name);
        await browser.keys(Key.Enter);
        await browser.waitUntil(async () => (await $$('.notice').map(el => el.getText())).some(text => text.includes(`"${name}"`)), { timeoutMsg: 'no notice after saving' });
    }

    type SavedSet = { name: string; groups: { name: string; isCollapsed: boolean; tabs: { state?: { file?: string } }[] }[] };
    async function savedSets(): Promise<SavedSet[]> {
        const json = await browser.executeObsidian(({ plugins }) => JSON.stringify((plugins.tabGroups as unknown as { settings: { groupSets: unknown } }).settings.groupSets));
        return JSON.parse(json) as SavedSet[];
    }

    // 💡 세트는 남긴 채 그룹을 풀고 그 탭들을 닫음
    async function closeGroups() {
        await browser.executeObsidian(async ({ plugins }) => {
            const plugin = plugins.tabGroups as unknown as { groups: Map<string, unknown>; deleteGroup(id: string): Promise<void> };
            for (const id of [...plugin.groups.keys()]) await plugin.deleteGroup(id);
        });
        await browser.waitUntil(async () => (await tabs()).map(info => info.title).join() === 'Delta', { timeoutMsg: 'the group tabs stayed open' });
    }

    it('saves the groups and opens them again, collapsed or not', async function () {
        await selectTab('Delta');
        await label('Play').click();
        await browser.waitUntil(async () => (await tab('Gamma')).hidden);
        await saveSet('Morning');

        await closeGroups();
        await runCommand('Tab Groups: Open a saved group set');
        await choose('Morning');

        await waitForMembers('Work', ['Alpha', 'Beta']);
        await label('Play').waitForExist();
        await expect(label('Play')).toHaveElementClass('is-collapsed');
        expect(await groupCount()).toBe(2);
        expect((await tabs()).map(info => info.title)).toEqual(['Delta', 'Alpha', 'Beta', 'Gamma']);
    });

    it('asks for a name when the name is left empty, keeping the window open', async function () {
        await runCommand('Tab Groups: Save the current groups as a set');
        const input = $('.modal input[type="text"]');
        await input.waitForDisplayed();
        await browser.keys(Key.Enter);
        await browser.waitUntil(async () => (await $$('.notice').map(el => el.getText())).some(text => text.includes('Type a name for the set first.')), { timeoutMsg: 'no notice for an empty name' });
        await expect(input).toBeDisplayed();
        expect(await savedSets()).toEqual([]);

        // 그 창에서 이름을 적으면 저장됨
        await browser.keys('Trip');
        await browser.keys(Key.Enter);
        await browser.waitUntil(async () => (await savedSets()).map(set => set.name).join() === 'Trip', { timeoutMsg: 'the set was not saved' });
    });

    it('replaces a set saved with the same name', async function () {
        await saveSet('Morning');
        await saveSet('Morning');
        const sets = await savedSets();
        expect(sets.map(set => set.name)).toEqual(['Morning']);
        expect(sets[0]!.groups.map(group => group.name)).toEqual(['Work', 'Play']);
    });

    it('deletes a set', async function () {
        await saveSet('Morning');
        await runCommand('Tab Groups: Delete a saved group set');
        await choose('Morning');
        // 💡 지우기 전에 확인 창 (#113): 취소하면 그대로, 삭제를 누르면 지움
        await $('.modal').$('button=Cancel').waitForDisplayed({ timeoutMsg: 'no confirmation before deleting the set' });
        await clickButton('Cancel');
        await browser.pause(300);
        expect(await savedSets()).toHaveLength(1);

        await runCommand('Tab Groups: Delete a saved group set');
        await choose('Morning');
        await clickButton('Delete');
        await browser.waitUntil(async () => (await savedSets()).length === 0, { timeoutMsg: 'the set was not deleted' });
    });

    it('follows a renamed note', async function () {
        await saveSet('Morning');
        await browser.executeObsidian(async ({ app }) => {
            const file = app.vault.getFileByPath('Alpha.md')!;
            await app.fileManager.renameFile(file, 'Alpha 2.md');
        });
        try {
            await browser.waitUntil(async () => (await savedSets())[0]!.groups[0]!.tabs.some(saved => saved.state?.file === 'Alpha 2.md'), {
                timeoutMsg: 'the set kept the old path',
            });
        } finally {
            await browser.executeObsidian(async ({ app }) => {
                const file = app.vault.getFileByPath('Alpha 2.md');
                if (file) await app.fileManager.renameFile(file, 'Alpha.md');
            });
        }
    });

    // 💡 이미 있는 그룹과 이름이 같은 세트를 열면 합칠지 다시 열지 물어봄 (#112)
    async function openSet(name: string) {
        await runCommand('Tab Groups: Open a saved group set');
        await choose(name);
        await $('.modal').$('button=Merge').waitForDisplayed({ timeoutMsg: 'no question about the open groups' });
    }

    it('merges a set into the groups that are already open, adding only the missing tabs', async function () {
        await saveSet('Morning');
        await selectTab('Beta');
        await runCommand('Close current tab');
        await waitForMembers('Work', ['Alpha']);

        await openSet('Morning');
        await clickButton('Merge');
        await waitForMembers('Work', ['Alpha', 'Beta']);
        expect(await members('Play')).toEqual(['Gamma']);
        expect(await groupCount()).toBe(2);
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    });

    it('opens the set again as new groups when asked to', async function () {
        await saveSet('Morning');
        await openSet('Morning');
        await clickButton('Open again');
        await browser.waitUntil(async () => (await groupCount()) === 4, { timeoutMsg: `groups: ${await groupCount()}` });
    });

    it('leaves everything as it is when the question is cancelled', async function () {
        await saveSet('Morning');
        await openSet('Morning');
        await clickButton('Cancel');
        await browser.pause(500);
        expect(await groupCount()).toBe(2);
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    });

    it('reopens a hidden group with the same name when merging', async function () {
        await saveSet('Morning');
        await label('Work').click({ button: 'right' });
        await clickButton('Hide group');
        await browser.waitUntil(async () => !(await titles()).includes('Alpha'), { timeoutMsg: 'the group tabs stayed open' });

        await openSet('Morning');
        await clickButton('Merge');
        await waitForMembers('Work', ['Alpha', 'Beta']);
        expect(await members('Play')).toEqual(['Gamma']);
        expect(await groupCount()).toBe(2);
    });

    // 💡 바꾸기 (#114): 그룹을 세트와 똑같이 맞춤. 없는 탭은 열고, 나중에 더한 탭은 그룹에서 뺌 (닫지 않음)
    it('replaces an open group with the set: missing tabs come back and tabs added later leave the group', async function () {
        await saveSet('Morning');
        await selectTab('Beta');
        await runCommand('Close current tab');
        await addToGroup('Delta', 'Work');
        await waitForMembers('Work', ['Alpha', 'Delta']);

        await openSet('Morning');
        await clickButton('Replace');
        await waitForMembers('Work', ['Alpha', 'Beta']);
        expect((await tab('Delta')).group).toBeNull();
        expect(await members('Play')).toEqual(['Gamma']);
        expect(await groupCount()).toBe(2);
    });

    it('replaces the remembered tabs of a hidden group and reopens it', async function () {
        await saveSet('Morning');
        await addToGroup('Delta', 'Work');
        await waitForMembers('Work', ['Alpha', 'Beta', 'Delta']);
        await label('Work').click({ button: 'right' });
        await clickButton('Hide group');
        await browser.waitUntil(async () => !(await titles()).includes('Alpha'), { timeoutMsg: 'the group tabs stayed open' });

        await openSet('Morning');
        await clickButton('Replace');
        await waitForMembers('Work', ['Alpha', 'Beta']);
        expect(await titles()).not.toContain('Delta');
        expect(await groupCount()).toBe(2);
    });
});
