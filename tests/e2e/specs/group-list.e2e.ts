import { $, browser, expect } from '@wdio/globals';
import { addToGroup, clickButton, createGroup, label, resetWorkspace, tab, titles, waitForMembers, selectTab } from '../helpers';

// 💡 그룹 목록 (#109): 리본 버튼의 메뉴나 사이드바 패널에서 그룹을 골라 그 그룹으로 갑니다.
// 시작: [Work] Alpha Beta | [Old] Gamma (숨김) | Delta
describe('group list', function () {
    async function setup(mode: string) {
        await resetWorkspace(undefined, { groupList: mode });
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await createGroup('Gamma', 'Old');
        await label('Old').click({ button: 'right' });
        await clickButton('Hide group');
        await browser.waitUntil(async () => !(await titles()).includes('Gamma'), { timeoutMsg: 'the group tabs stayed open' });
        // 💡 Work를 접고 Delta를 골라 둠
        await selectTab('Delta');
        await label('Work').click();
        await browser.waitUntil(async () => (await tab('Alpha')).hidden, { timeoutMsg: 'the group did not collapse' });
    }

    const menuItem = (title: string) => $(`.//div[contains(@class, "menu-item-title") and normalize-space()='${title}']`);
    const panelRow = (name: string) => $(`.//div[contains(@class, "tab-group-list-item")][.//div[contains(@class, "tree-item-inner") and normalize-space()="${name}"]]`);

    it('shows no ribbon button and no panel when off', async function () {
        await setup('off');
        await expect($('.tab-group-list-ribbon')).not.toBeDisplayed();
        await expect($('.tab-group-list-item')).not.toBeExisting();
    });

    it('lists the groups in the ribbon button menu and goes to the chosen group', async function () {
        await setup('ribbon');
        await $('.tab-group-list-ribbon').click();
        await menuItem('Work · 2').waitForDisplayed({ timeoutMsg: 'Work is not in the menu' });
        await expect(menuItem('Old · Hidden')).toBeDisplayed();

        await menuItem('Work · 2').click();
        await browser.waitUntil(async () => (await tab('Alpha')).active, { timeoutMsg: 'did not go to the group' });
        await expect(label('Work')).not.toHaveElementClass('is-collapsed');
    });

    it('lists the groups in the sidebar panel and reopens a hidden group from it', async function () {
        await setup('panel');
        // 💡 패널은 사이드바 탭이라 처음엔 가려져 있음: 보이게 함
        await browser.executeObsidian(async ({ app }) => {
            const leaf = app.workspace.getLeavesOfType('tab-groups-list')[0];
            if (leaf) await app.workspace.revealLeaf(leaf);
        });
        await panelRow('Work').waitForDisplayed({ timeoutMsg: 'no Work row in the panel' });
        await expect(panelRow('Work').$('.tree-item-flair')).toHaveText('2');
        await expect(panelRow('Old')).toHaveElementClass('is-hidden-group');

        await panelRow('Old').click();
        await waitForMembers('Old', ['Gamma']);
        // 💡 목록도 따라 바뀜
        await browser.waitUntil(async () => !((await panelRow('Old').getAttribute('class')) ?? '').includes('is-hidden-group'), { timeoutMsg: 'the row still shows the group as hidden' });
    });
});
