import { $, browser, expect } from '@wdio/globals';
import { Key } from 'webdriverio';
import { addToGroup, choose, clickButton, createGroup, groupCount, label, resetWorkspace, runCommand, tab, tabHeader, tabs, waitForMembers, selectTab } from '../helpers';

describe('groups', function () {
    beforeEach(async function () {
        await resetWorkspace();
    });

    it('creates a group from the command palette', async function () {
        await createGroup('Alpha', 'Work');

        await expect(label('Work')).toBeDisplayed();
        expect((await tab('Alpha')).group).not.toBeNull();
        expect((await tab('Beta')).group).toBeNull();
        expect(await groupCount()).toBe(1);
    });

    it('adds the current tab to a group and keeps the group together', async function () {
        await createGroup('Alpha', 'Work');
        await selectTab('Gamma');
        await runCommand('Tab Groups: Add the current tab to a group');
        await choose('Work');

        // 💡 그룹 탭들은 붙어 있어야 함 (Gamma가 Alpha 바로 뒤로 옮겨짐)
        await browser.waitUntil(async () => (await tab('Gamma')).group !== null);
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta']);
    });

    it('collapses and expands the group when its label is clicked', async function () {
        await createGroup('Alpha', 'Work');
        await selectTab('Alpha');

        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Alpha')).hidden);
        await expect(label('Work')).toHaveElementClass('is-collapsed');
        // 💡 접힌 그룹의 탭이 선택돼 있으면 옆의 보이는 탭으로 옮김
        expect((await tab('Beta')).active).toBe(true);

        await label('Work').click();
        await browser.waitUntil(async () => !(await tab('Alpha')).hidden);
        await expect(label('Work')).not.toHaveElementClass('is-collapsed');
    });

    // 💡 닫힌 탭 대신 옵시디언이 고르는 옆 탭이 접힌 그룹 안이면, 그룹을 펼치지 않고 보이는 탭으로 옮김
    it('keeps a collapsed group collapsed when the tab after it is closed', async function () {
        await createGroup('Beta', 'Work');
        await addToGroup('Gamma', 'Work');
        await selectTab('Delta');
        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Beta')).hidden);

        await browser.keys([Key.Ctrl, 'w']);
        await browser.waitUntil(async () => !(await tabs()).some(info => info.title === 'Delta'));
        await browser.pause(300);

        await expect(label('Work')).toHaveElementClass('is-collapsed');
        expect((await tab('Beta')).hidden).toBe(true);
        expect((await tab('Gamma')).hidden).toBe(true);
        expect((await tab('Alpha')).active).toBe(true);
    });

    it('moves to the other side when the collapsed group comes after the closed tab', async function () {
        await createGroup('Gamma', 'Work');
        await addToGroup('Delta', 'Work');
        await selectTab('Beta');
        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Gamma')).hidden);

        await browser.keys([Key.Ctrl, 'w']);
        await browser.waitUntil(async () => !(await tabs()).some(info => info.title === 'Beta'));
        await browser.pause(300);

        await expect(label('Work')).toHaveElementClass('is-collapsed');
        expect((await tab('Gamma')).hidden).toBe(true);
        expect((await tab('Alpha')).active).toBe(true);
    });

    it('expands the collapsed group when only its tabs are left', async function () {
        await resetWorkspace(['Alpha', 'Beta', 'Gamma']);
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await selectTab('Gamma');
        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Alpha')).hidden);

        await browser.keys([Key.Ctrl, 'w']);
        await browser.waitUntil(async () => !(await tabs()).some(info => info.title === 'Gamma'));

        await expect(label('Work')).not.toHaveElementClass('is-collapsed');
        await browser.waitUntil(async () => (await tabs()).every(info => !info.hidden), { timeoutMsg: 'the group stayed collapsed' });
        expect((await tabs()).some(info => info.active)).toBe(true);
    });

    it('creates a group from all ungrouped tabs', async function () {
        await createGroup('Alpha', 'Work');
        await selectTab('Gamma');
        await runCommand('Tab Groups: Create tab group from all ungrouped tabs');
        const input = $('.modal input[type="text"]');
        await input.waitForDisplayed();
        await browser.keys('Rest');
        await browser.keys(Key.Enter);

        await waitForMembers('Rest', ['Beta', 'Gamma', 'Delta']);
        await waitForMembers('Work', ['Alpha']);
    });

    it('groups tabs by folder', async function () {
        await resetWorkspace(['Alpha', 'Projects/Plan', 'Beta', 'Projects/Tasks']);
        await runCommand('Tab Groups: Group tabs by folder');

        // 💡 폴더 이름이 그룹 이름 (보관함 맨 위의 노트는 보관함 이름의 그룹)
        await label('Projects').waitForExist({ timeoutMsg: 'no Projects group' });
        await waitForMembers('Projects', ['Plan', 'Tasks']);
        expect(await groupCount()).toBe(2);
        const vault = await browser.executeObsidian(({ app }) => app.vault.getName());
        await waitForMembers(vault, ['Alpha', 'Beta']);
    });

    it('does not group a folder with only one ungrouped tab', async function () {
        await resetWorkspace(['Alpha', 'Projects/Plan']);
        await runCommand('Tab Groups: Group tabs by folder');
        await $('.notice*=No folder has two or more ungrouped tabs').waitForExist({ timeoutMsg: 'no notice' });
        expect(await groupCount()).toBe(0);
    });

    it('opens a new tab at the end of the group from the group window', async function () {
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await label('Work').click({ button: 'right' });
        await clickButton('New tab in group');

        await waitForMembers('Work', ['Alpha', 'Beta', 'New tab']);
        expect((await tab('New tab')).active).toBe(true);
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Beta', 'New tab', 'Gamma', 'Delta']);
    });

    it('opens a note in the new grouped tab even when grouped tabs are locked', async function () {
        await resetWorkspace(['Alpha', 'Beta'], { lockGroupedTabs: true });
        await createGroup('Alpha', 'Work');
        await runCommand('Tab Groups: Open a new tab in the current group');
        await waitForMembers('Work', ['Alpha', 'New tab']);

        // 💡 옵시디언은 지금 탭이 빈 탭이면 새 탭 대신 그 탭을 씀: 빠른 전환기로 연 노트가 그 탭에 열려 그룹에 남음
        await browser.keys([Key.Ctrl, 'o']);
        await choose('Epsilon');
        await waitForMembers('Work', ['Alpha', 'Epsilon']);
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Epsilon', 'Beta']);
    });

    it('removes the current tab from its group', async function () {
        await createGroup('Alpha', 'Work');
        await runCommand('Tab Groups: Remove the current tab from its group');

        await browser.waitUntil(async () => (await tab('Alpha')).group === null);
        await expect(label('Work')).not.toBeExisting();
    });

    it('renames a group from the label menu', async function () {
        await createGroup('Alpha', 'Work');
        await label('Work').click({ button: 'right' });

        const input = $('.modal input[type="text"]');
        await input.waitForDisplayed();
        await input.click();
        await browser.keys([Key.Ctrl, 'a']);
        await browser.keys('Personal');
        await clickButton('Save');

        await expect(label('Personal')).toBeDisplayed();
    });

    it('hides a group and reopens it with the same tabs', async function () {
        await createGroup('Alpha', 'Work');
        await selectTab('Beta');
        await runCommand('Tab Groups: Add the current tab to a group');
        await choose('Work');
        await browser.waitUntil(async () => (await tab('Beta')).group !== null);

        await label('Work').click({ button: 'right' });
        await clickButton('Hide group');
        await browser.waitUntil(async () => (await tabs()).length === 2);
        expect((await tabs()).map(info => info.title)).toEqual(['Gamma', 'Delta']);
        await expect(label('Work')).not.toBeExisting();

        await runCommand('Tab Groups: Reopen a hidden group');
        await choose('Work');
        await label('Work').waitForExist();
        await waitForMembers('Work', ['Alpha', 'Beta']);
    });

    it('ungroups a group and keeps its tabs open', async function () {
        await createGroup('Alpha', 'Work');
        await label('Work').click({ button: 'right' });
        await clickButton('Ungroup');

        await expect(label('Work')).not.toBeExisting();
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        expect(await groupCount()).toBe(0);
    });

    it('deletes a group and its tabs after confirming', async function () {
        await createGroup('Alpha', 'Work');
        await label('Work').click({ button: 'right' });
        await clickButton('Delete group');
        await clickButton('Delete');

        await browser.waitUntil(async () => (await tabs()).length === 3);
        expect((await tabs()).map(info => info.title)).toEqual(['Beta', 'Gamma', 'Delta']);
        expect(await groupCount()).toBe(0);
    });

    // 💡 라벨에 마우스를 올리면 옵시디언 툴팁에 그룹의 탭 제목이 한 줄에 하나씩
    async function labelTooltip(name: string): Promise<string[]> {
        await $('.workspace-leaf.mod-active .view-content').moveTo();
        await $('.tooltip').waitForExist({ reverse: true });
        await label(name).moveTo();
        await $('.tooltip').waitForDisplayed({ timeoutMsg: 'no tooltip on the label' });
        return (await browser.execute(() => (document.querySelector('.tooltip') as HTMLElement).innerText)).split('\n');
    }

    it('shows the titles of the group\'s tabs when hovering over its label', async function () {
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await addToGroup('Gamma', 'Work');
        await waitForMembers('Work', ['Alpha', 'Beta', 'Gamma']);
        expect(await labelTooltip('Work')).toEqual(['Work · 3 tabs', '• Alpha', '• Beta', '• Gamma']);

        // 접힌 그룹도 숨은 탭 제목을 보여 줌
        await selectTab('Delta');
        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Alpha')).hidden);
        expect(await labelTooltip('Work')).toEqual(['Work · 3 tabs', '• Alpha', '• Beta', '• Gamma']);
    });

    it('follows a renamed note in the label tooltip', async function () {
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await waitForMembers('Work', ['Alpha', 'Beta']);
        const rename = (from: string, to: string) => browser.executeObsidian(async ({ app }, from, to) => {
            await app.fileManager.renameFile(app.vault.getFileByPath(from)!, to);
        }, from, to);
        await rename('Beta.md', 'Beta renamed.md');
        try {
            await browser.waitUntil(async () => (await tabs()).some(info => info.title === 'Beta renamed'));
            expect(await labelTooltip('Work')).toEqual(['Work · 2 tabs', '• Alpha', '• Beta renamed']);
        } finally {
            await rename('Beta renamed.md', 'Beta.md');
        }
    });

    it('keeps each tab title on one line in the label tooltip, cutting long ones with an ellipsis', async function () {
        const long = 'A very long note title that would not fit on one line of the tooltip';
        const rename = (from: string, to: string) => browser.executeObsidian(async ({ app }, from, to) => {
            await app.fileManager.renameFile(app.vault.getFileByPath(from)!, to);
        }, from, to);
        await rename('Beta.md', `${long}.md`);
        try {
            await createGroup(long, 'Work');
            await waitForMembers('Work', [long]);
            // 개수가 하나면 단수형
            expect(await labelTooltip('Work')).toEqual(['Work · 1 tab', `• ${long}`]);
            const box = await browser.execute(() => {
                const tooltip = document.querySelector('.tooltip') as HTMLElement;
                return {
                    width: tooltip.getBoundingClientRect().width,
                    lines: tooltip.clientHeight / parseFloat(getComputedStyle(tooltip).lineHeight),
                    cut: tooltip.scrollWidth > tooltip.clientWidth,
                };
            });
            // 긴 제목이 줄을 바꾸지 않고 잘림: 폭은 최대(320px) 근처, 높이는 두 줄(+ 여백)
            // (폭은 옵시디언이 재서 정하는데 1.8.7은 여백만큼 넓음. 자르지 않으면 이 제목은 480px쯤)
            expect(box.cut).toBe(true);
            expect(box.width).toBeLessThanOrEqual(360);
            expect(box.lines).toBeLessThan(3);
        } finally {
            await rename(`${long}.md`, 'Beta.md');
        }
    });

    // 💡 "새 탭을 현재 그룹에 열기" (#111): 그룹 탭을 보고 있을 때 연 새 탭이 그 그룹에 들어감
    // 💡 링크를 새 탭으로 열기 (Ctrl+클릭과 같음)
    const openInNewTab = (note: string) => browser.executeObsidian(async ({ app }, note) => { await app.workspace.openLinkText(note, '', true); }, note);

    it('keeps a note opened in a new tab out of the group by default', async function () {
        await createGroup('Alpha', 'Work');
        await selectTab('Alpha');
        await openInNewTab('Epsilon');
        await browser.waitUntil(async () => (await tabs()).some(info => info.title === 'Epsilon'), { timeoutMsg: 'Epsilon did not open' });
        await browser.pause(300);
        expect((await tab('Epsilon')).group).toBeNull();
        await waitForMembers('Work', ['Alpha']);
    });

    it('opens a note opened in a new tab in the current group when that setting is on', async function () {
        await resetWorkspace(undefined, { openInGroup: true });
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await selectTab('Alpha');
        await openInNewTab('Epsilon');
        await waitForMembers('Work', ['Alpha', 'Epsilon', 'Beta']);

        // 💡 새 탭 명령은 탭 바 맨 끝에 열려서 그룹 밖
        await runCommand('New tab');
        await browser.waitUntil(async () => (await tabs()).some(info => info.title === 'New tab'), { timeoutMsg: 'no new tab' });
        await browser.pause(300);
        expect((await tab('New tab')).group).toBeNull();
    });

    it('opens a note from a locked grouped tab in a new tab inside the group when both settings are on', async function () {
        await resetWorkspace(undefined, { openInGroup: true, lockGroupedTabs: true });
        await createGroup('Alpha', 'Work');
        await selectTab('Alpha');
        await browser.executeObsidian(async ({ app }) => { await app.workspace.openLinkText('Epsilon', '', false); });
        await browser.waitUntil(async () => (await tabs()).some(info => info.title === 'Epsilon'), { timeoutMsg: 'Epsilon did not open' });
        await waitForMembers('Work', ['Alpha', 'Epsilon']);
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Epsilon', 'Beta', 'Gamma', 'Delta']);
    });

    // 💡 그룹 탭에서 새 탭으로 연 노트는 그룹 밖(그룹 뒤)으로 옮겨지는데, 그 탭을 한 번 누르면 바로 그 탭이 열려야 함 (#124)
    // (옵시디언은 탭 머리를 누르면 탭 머리 목록에서의 자리로 탭을 골라서, 그 목록도 함께 옮기지 않으면 옆 탭이 열렸음)
    for (const [how, lock] of [['with Ctrl+click', false], ['from a locked grouped tab', true]] as const) {
        it(`selects a tab opened ${how} on the first click`, async function () {
            await resetWorkspace(undefined, { lockGroupedTabs: lock });
            await createGroup('Alpha', 'Work');
            await addToGroup('Beta', 'Work');
            await selectTab('Alpha');
            await browser.executeObsidian(async ({ app }, lock) => { await app.workspace.openLinkText('Epsilon', '', !lock); }, lock);
            await browser.waitUntil(async () => (await tabs()).map(info => info.title).join() === 'Alpha,Beta,Epsilon,Gamma,Delta', {
                timeoutMsg: `tabs: ${(await tabs()).map(info => info.title).join()}`,
            });
            await selectTab('Epsilon');
            expect((await tab('Epsilon')).active).toBe(true);
        });
    }

    // 💡 탭 우클릭 메뉴의 그룹 항목: 기본은 메뉴에 바로, 설정을 켜면 "Tab group" 하위 메뉴 하나에 (#115)
    const menuItem = (title: string) => $(`.//div[contains(@class, "menu-item-title") and normalize-space()='${title}']`);
    const setSubmenu = (on: boolean) => browser.executeObsidian(async ({ plugins }, on) => {
        const plugin = plugins.tabGroups as unknown as { settings: { tabMenuSubmenu: boolean }; saveSettings(): Promise<void> };
        plugin.settings.tabMenuSubmenu = on;
        await plugin.saveSettings();
    }, on);

    it('lists the group items right in the tab menu by default', async function () {
        await createGroup('Alpha', 'Work');
        await tabHeader('Gamma').click({ button: 'right' });
        await menuItem('Add to "Work"').waitForDisplayed({ timeoutMsg: 'no group items in the tab menu' });
        await expect(menuItem('Create tab group')).toBeDisplayed();
        await expect(menuItem('Tab group')).not.toBeExisting();
        await browser.keys(Key.Escape);
    });

    it('puts the group items under a "Tab group" submenu when that setting is on', async function () {
        await setSubmenu(true);
        await createGroup('Alpha', 'Work');
        // 선택된 탭(옵시디언의 파일 메뉴)과 선택되지 않은 탭(짧은 메뉴) 둘 다
        for (const title of ['Delta', 'Gamma']) {
            if (title === 'Delta') await selectTab('Delta');
            await tabHeader(title).click({ button: 'right' });
            await menuItem('Tab group').waitForDisplayed({ timeoutMsg: `no "Tab group" entry in the menu of ${title}` });
            expect(await $('.menu').$(`.//div[contains(@class, "menu-item-title") and normalize-space()='Create tab group']`).isDisplayed()).toBe(false);
            await browser.keys(Key.Escape);
            await $('.menu').waitForExist({ reverse: true });
        }

        await tabHeader('Gamma').click({ button: 'right' });
        await menuItem('Tab group').moveTo();
        await menuItem('Add to "Work"').waitForDisplayed({ timeoutMsg: 'the submenu did not open' });
        await menuItem('Add to "Work"').click();
        await waitForMembers('Work', ['Alpha', 'Gamma']);
    });
});
