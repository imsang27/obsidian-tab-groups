import { $, browser, expect } from '@wdio/globals';
import { addToGroup, createGroup, label, resetWorkspace, selectTab, tab, titles } from '../helpers';

// 💡 파일 탐색기에서 노트를 눌렀을 때, 그 노트가 이미 그룹 탭에 열려 있으면 그 탭으로 감 (#110)
// 시작: [Work] Alpha Beta | Gamma Delta, 그룹 탭 잠금 켜짐
describe('opening a note from the file explorer', function () {
    beforeEach(async function () {
        await resetWorkspace(undefined, { lockGroupedTabs: true });
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
    });

    const explorerItem = (path: string) => $(`.nav-file-title[data-path="${path}"]`);

    async function openFromExplorer(path: string) {
        await explorerItem(path).waitForDisplayed({ timeoutMsg: `${path} is not in the file explorer` });
        await explorerItem(path).click();
        await browser.pause(500);
    }

    it('stays on the selected grouped tab when its own note is clicked', async function () {
        await selectTab('Alpha');
        await openFromExplorer('Alpha.md');
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        expect((await tab('Alpha')).active).toBe(true);
    });

    it('goes to another grouped tab that already has the note', async function () {
        await selectTab('Alpha');
        await openFromExplorer('Beta.md');
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        expect((await tab('Beta')).active).toBe(true);
    });

    it('expands a collapsed group to show the tab that already has the note', async function () {
        await selectTab('Delta');
        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Alpha')).hidden, { timeoutMsg: 'the group did not collapse' });

        await openFromExplorer('Alpha.md');
        await browser.waitUntil(async () => (await tab('Alpha')).active, { timeoutMsg: 'did not go to the tab' });
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        await expect(label('Work')).not.toHaveElementClass('is-collapsed');
    });

    it('still opens a note that isn\'t open anywhere in a new tab, keeping the grouped tab', async function () {
        await selectTab('Alpha');
        await openFromExplorer('Epsilon.md');
        await browser.waitUntil(async () => (await titles()).includes('Epsilon'), { timeoutMsg: 'Epsilon did not open' });
        expect((await tab('Epsilon')).group).toBeNull();
        expect((await titles()).filter(title => title === 'Alpha')).toHaveLength(1);
    });
});

// 💡 잠금을 꺼 둔 채 "노트가 열린 그룹 탭으로 가기"를 켜면, 보이는 그룹 탭에 열린 노트도 그 탭으로 감 (#110)
// 시작: [Work] Alpha Beta | Gamma Delta, 그룹 탭 잠금 꺼짐
describe('going to the grouped tab that already has the note, with the lock off', function () {
    const explorerItem = (path: string) => $(`.nav-file-title[data-path="${path}"]`);

    async function openFromExplorer(path: string) {
        await explorerItem(path).waitForDisplayed({ timeoutMsg: `${path} is not in the file explorer` });
        await explorerItem(path).click();
        await browser.pause(500);
    }

    async function setUp(goToGroupedTab: boolean) {
        await resetWorkspace(undefined, { goToGroupedTab });
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
    }

    it('goes to the grouped tab from a tab outside the group', async function () {
        await setUp(true);
        await selectTab('Gamma');
        await openFromExplorer('Beta.md');
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        expect((await tab('Beta')).active).toBe(true);
    });

    it('goes to the grouped tab from another grouped tab', async function () {
        await setUp(true);
        await selectTab('Alpha');
        await openFromExplorer('Beta.md');
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        expect((await tab('Beta')).active).toBe(true);
    });

    it('opens the note in the tab you\'re on when the setting is off, as Obsidian does', async function () {
        await setUp(false);
        await selectTab('Gamma');
        await openFromExplorer('Beta.md');
        await browser.waitUntil(async () => !(await titles()).includes('Gamma'), { timeoutMsg: 'Gamma was not replaced' });
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Beta', 'Delta']);
    });
});

// 💡 파일 탐색기를 팝아웃 창으로 옮겨도 똑같이 그룹 탭으로 감 (탐색기 클릭은 창마다 받아야 함)
// 시작: 메인 창 [Work] Alpha Beta | Gamma Delta, 그룹 탭 잠금 켜짐, 팝아웃 창에 파일 탐색기를 하나 더 엶
describe('opening a note from a file explorer in a pop-out window', function () {
    let main: string;

    beforeEach(async function () {
        await resetWorkspace(undefined, { lockGroupedTabs: true });
        main = await browser.getWindowHandle();
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
    });

    afterEach(async function () {
        await browser.switchToWindow(main);
        await browser.executeObsidian(async ({ app }) => {
            // 💡 팝아웃 창의 탭을 모두 닫아 창을 닫음 (왼쪽 사이드바의 탐색기는 그대로)
            const leaves: { detach(): void }[] = [];
            app.workspace.iterateAllLeaves(leaf => { if (leaf.view.containerEl.doc !== document) leaves.push(leaf); });
            leaves.forEach(leaf => leaf.detach());
        });
        await browser.waitUntil(async () => (await browser.getWindowHandles()).length === 1, { timeoutMsg: 'the pop-out window stayed open' });
    });

    it('goes to the grouped tab that already has the note', async function () {
        const before = await browser.getWindowHandles();
        await selectTab('Gamma');
        await browser.executeObsidian(async ({ app }) => {
            await app.workspace.openPopoutLeaf().setViewState({ type: 'file-explorer' });
        });
        await browser.waitUntil(async () => (await browser.getWindowHandles()).length > before.length, { timeoutMsg: 'no pop-out window' });
        const popout = (await browser.getWindowHandles()).find(handle => !before.includes(handle))!;
        await browser.switchToWindow(popout);
        const item = $('.nav-file-title[data-path="Beta.md"]');
        await item.waitForDisplayed({ timeoutMsg: 'Beta.md is not in the pop-out file explorer' });
        await item.click();
        await browser.pause(500);

        await browser.switchToWindow(main);
        expect(await titles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        expect((await tab('Beta')).active).toBe(true);
    });
});
