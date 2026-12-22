import { $, $$, browser, expect } from '@wdio/globals';
import { Key } from 'webdriverio';
import { createGroup, groupCount, label, resetWorkspace, tabs, waitForMembers, selectTab } from '../helpers';

// 💡 설정 → 커뮤니티 플러그인 → Tab Groups 화면을 사람처럼 조작합니다.
// 옵시디언 1.13부터는 getSettingDefinitions(), 그 전에는 display()로 그려서 latest와 earliest가 서로 다른 코드를 확인합니다.
// 1.14부터는 설정이 따로 창(팝아웃)으로 열리고, 그 전에는 지금 창 안의 모달로 열립니다.

let mainWindow = '';
let settingsWindow = '';

async function openSettings() {
    mainWindow = await browser.getWindowHandle();
    const before = await browser.getWindowHandles();
    await browser.executeObsidian(({ app }) => {
        const setting = (app as unknown as { setting: { open(): void; openTabById(id: string): void } }).setting;
        setting.open();
        setting.openTabById('tab-groups');
    });
    // 💡 새 창이 열리면 그 창으로, 아니면 지금 창의 모달
    await browser.pause(300);
    settingsWindow = (await browser.getWindowHandles()).find(handle => !before.includes(handle)) ?? mainWindow;
    await browser.switchToWindow(settingsWindow);
    await settingItem('Group style').waitForDisplayed();
}

async function closeSettings() {
    if (!mainWindow) return;
    await browser.switchToWindow(mainWindow);
    await browser.executeObsidian(({ app }) => (app as unknown as { setting: { close(): void } }).setting.close());
    await browser.waitUntil(async () => (await browser.getWindowHandles()).length === 1 && !(await $('.mod-settings').isExisting()), {
        timeoutMsg: 'the settings stayed open',
    });
    mainWindow = '';
}

// 💡 설정을 연 채로 메인 창의 탭·그룹을 보고 다시 설정 쪽으로 돌아옵니다.
async function inMainWindow<T>(check: () => Promise<T>): Promise<T> {
    await browser.switchToWindow(mainWindow);
    try {
        return await check();
    } finally {
        await browser.switchToWindow(settingsWindow);
    }
}

// 💡 이름이 name인 설정 줄 (그룹 줄은 이름 앞에 색 견본이 붙지만 글자가 없어 이름만 비교됨)
// 이름 전체로 맞춤: 앞부분으로 맞추면 "Empty"가 "Empty trash" 줄도 찾음 (WebdriverIO 10은 둘 이상 찾으면 오류)
// 클래스는 낱말 단위로 맞춤: 1.14는 줄들을 감싸는 요소의 클래스에도 "setting-item"이 들어 있음
// 💡 드롭다운: 옵시디언 1.15는 너비를 재려고 숨은 select(.is-measuring)를 하나 더 둠
const DROPDOWN = 'select:not(.is-measuring)';

function settingItem(name: string) {
    const hasClass = (cls: string) => `contains(concat(" ", normalize-space(@class), " "), " ${cls} ")`;
    return $(`//div[${hasClass('mod-settings')}]//div[${hasClass('setting-item')}][.//div[${hasClass('setting-item-name')}][normalize-space() = "${name}"]]`);
}

function noGroupsText() {
    return $('//div[contains(@class, "mod-settings")]//*[contains(text(), "No groups yet.")]');
}

async function savedSetting(key: string): Promise<unknown> {
    return browser.executeObsidian(({ plugins }, key) => (plugins.tabGroups as unknown as { settings: Record<string, unknown> }).settings[key], key);
}

async function closeTab(title: string) {
    await selectTab(title);
    await browser.keys([Key.Ctrl, 'w']);
    await browser.waitUntil(async () => !(await tabs()).some(info => info.title === title));
}

describe('settings tab', function () {
    afterEach(async function () {
        await closeSettings();
        // 💡 다른 테스트가 영어 문구로 찾으므로, 테스트가 실패해도 언어는 자동으로 되돌림
        await browser.executeObsidian(async ({ app }) => {
            type Tab = { id: string; changeLanguage(language: string): Promise<void> };
            const tab = (app as unknown as { setting: { pluginTabs: Tab[] } }).setting.pluginTabs.find(tab => tab.id === 'tab-groups');
            await tab?.changeLanguage('auto');
        });
    });

    it('applies the group style as soon as it is chosen', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await openSettings();

        await settingItem('Group style').$(DROPDOWN).selectByAttribute('value', 'classic');
        await inMainWindow(() => expect($('body')).toHaveElementClass('tab-groups-style-classic'));
        expect(await savedSetting('groupStyle')).toBe('classic');

        await settingItem('Group style').$(DROPDOWN).selectByAttribute('value', 'underline');
        await inMainWindow(() => expect($('body')).not.toHaveElementClass('tab-groups-style-classic'));
        expect(await savedSetting('groupStyle')).toBe('underline');
    });

    it('shows the tab count on labels as soon as it is chosen', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await openSettings();

        await settingItem('Tab count on group labels').$(DROPDOWN).selectByAttribute('value', 'all');
        expect(await savedSetting('labelTabCount')).toBe('all');
        await inMainWindow(() => expect(label('Work').$('.tab-group-label-count')).toHaveText('1'));

        await settingItem('Tab count on group labels').$(DROPDOWN).selectByAttribute('value', 'off');
        await inMainWindow(() => expect(label('Work').$('.tab-group-label-count')).not.toBeExisting());
    });

    it('saves the toggles and shows them again when reopened', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await openSettings();

        await settingItem('Remove a group when its last tab closes').$('.checkbox-container').click();
        await settingItem('Lock grouped tabs').$('.checkbox-container').click();
        await settingItem('Suggest a name and color for new groups').$('.checkbox-container').click();
        // 💡 기본이 켜짐인 설정
        await settingItem('Reopen closed tabs in their place').$('.checkbox-container').click();
        await browser.waitUntil(async () => (await savedSetting('removeEmptyGroups')) === true && (await savedSetting('lockGroupedTabs')) === true && (await savedSetting('suggestGroupName')) === true && (await savedSetting('reopenInPlace')) === false, {
            timeoutMsg: 'the toggles were not saved',
        });

        await closeSettings();
        await openSettings();
        await expect(settingItem('Remove a group when its last tab closes').$('.checkbox-container')).toHaveElementClass('is-enabled');
        await expect(settingItem('Lock grouped tabs').$('.checkbox-container')).toHaveElementClass('is-enabled');
        await expect(settingItem('Suggest a name and color for new groups').$('.checkbox-container')).toHaveElementClass('is-enabled');
        await expect(settingItem('Reopen closed tabs in their place').$('.checkbox-container')).not.toHaveElementClass('is-enabled');

        // 💡 바꾼 설정이 실제 동작에도 쓰임: 마지막 탭을 닫으면 그룹도 지워짐
        await closeSettings();
        await createGroup('Alpha', 'Work');
        await closeTab('Alpha');
        await browser.waitUntil(async () => (await groupCount()) === 0, { timeoutMsg: 'the group was not removed' });
    });

    it('changes its own text when the language changes', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await openSettings();
        await settingItem('Language').$(DROPDOWN).selectByAttribute('value', 'ko');
        expect(await savedSetting('language')).toBe('ko');
        await settingItem('그룹 표시 모양').waitForDisplayed({ timeoutMsg: 'the settings were not shown in Korean' });

        await settingItem('언어').$(DROPDOWN).selectByAttribute('value', 'auto');
        await settingItem('Language').waitForDisplayed({ timeoutMsg: 'the settings were not shown in English again' });
    });

    it('lists the groups with their open tabs', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await openSettings();
        await expect(noGroupsText()).toBeDisplayed();
        await closeSettings();

        await createGroup('Alpha', 'Work');
        await openSettings();
        await expect(settingItem('Work').$('.setting-item-description')).toHaveText('1 open tab');
        await expect(settingItem('Work').$('button=Reopen')).not.toBeExisting();
    });

    it('updates the list when a group changes while it is open', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await openSettings();
        await expect(settingItem('Work').$('.setting-item-description')).toHaveText('1 open tab');

        // 💡 설정을 연 채 그룹의 마지막 탭을 닫음 (1.14 미만은 설정이 창을 덮어 탭을 직접 누를 수 없어서 명령으로 닫음)
        await browser.executeObsidian(({ app }) => {
            app.workspace.iterateAllLeaves(leaf => { if (leaf.getDisplayText() === 'Alpha') leaf.detach(); });
        });
        await expect(settingItem('Work').$('.setting-item-description')).toHaveText('Hidden · 1 saved tab');
        await expect(settingItem('Work').$('button=Reopen')).toBeDisplayed();
    });

    it('reopens a hidden group from the list', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await closeTab('Alpha');
        await openSettings();

        await expect(settingItem('Work').$('.setting-item-description')).toHaveText('Hidden · 1 saved tab');
        await settingItem('Work').$('button=Reopen').click();

        await inMainWindow(async () => {
            await label('Work').waitForExist();
            await waitForMembers('Work', ['Alpha']);
        });
        await expect(settingItem('Work').$('.setting-item-description')).toHaveText('1 open tab');
    });

    it('deletes a group and its tabs after confirming', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await openSettings();

        await settingItem('Work').$('button=Delete group').click();
        // 💡 확인 창은 설정 위에 뜨는 마지막 모달
        const confirm = $('(//div[contains(@class, "modal-container")])[last()]');
        await confirm.$('button=Delete').waitForDisplayed();
        await confirm.$('button=Delete').click();

        await browser.waitUntil(async () => (await groupCount()) === 0, { timeoutMsg: 'the group was not deleted' });
        await expect(noGroupsText()).toBeDisplayed();
        await inMainWindow(() => browser.waitUntil(async () => (await tabs()).map(info => info.title).join() === 'Beta', {
            timeoutMsg: "the group's tab was not closed",
        }));
    });

    // 💡 숨긴 그룹은 열린 탭이 없어도 기억한 탭을 잃으므로 확인 뒤 지움, 아무것도 없는 그룹은 바로 지움 (#113)
    it('asks before deleting a hidden group, and deletes an empty group right away', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await label('Work').click({ button: 'right' });
        await $('.modal').$('button=Hide group').click();
        await browser.waitUntil(async () => (await tabs()).map(info => info.title).join() === 'Beta', { timeoutMsg: 'the group tabs stayed open' });
        await browser.executeObsidian(async ({ plugins }) => {
            const plugin = plugins.tabGroups as unknown as { groups: Map<string, unknown>; saveSettings(): Promise<void> };
            plugin.groups.set('group-empty', { name: 'Empty', color: '#e03131', leafIds: new Set(), isCollapsed: false, tabs: [] });
            await plugin.saveSettings();
        });
        await openSettings();
        // 💡 확인 창은 설정 위에 뜨는 마지막 모달 (누를 때마다 다시 찾음)
        const confirm = () => $('(//div[contains(@class, "modal-container")])[last()]');

        await settingItem('Work').$('button=Delete group').click();
        await confirm().$('button=Cancel').waitForDisplayed({ timeoutMsg: 'no confirmation before deleting the hidden group' });
        await expect(confirm().$('p')).toHaveText(expect.stringContaining('remembers'));
        await confirm().$('button=Cancel').click();
        await browser.pause(300);
        expect(await groupCount()).toBe(2);

        await settingItem('Work').$('button=Delete group').click();
        await confirm().$('button=Delete').waitForDisplayed();
        await confirm().$('button=Delete').click();
        await browser.waitUntil(async () => (await groupCount()) === 1, { timeoutMsg: 'the hidden group was not deleted' });

        await settingItem('Empty').$('button=Delete group').click();
        await browser.waitUntil(async () => (await groupCount()) === 0, { timeoutMsg: 'the empty group was not deleted right away' });
    });

    // 💡 그룹 세트: 맨 위 "새 세트" 줄에서 창 없이 바로 저장하고, 세트마다 열거나 지움
    const setNames = async () => (await savedSetting('groupSets') as { name: string }[]).map(set => set.name);

    it('saves the current groups as a set right from the settings tab', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await openSettings();
        await expect($('//div[contains(@class, "mod-settings")]//*[contains(text(), "No saved sets yet.")]')).toBeDisplayed();

        // 버튼으로 저장 → 창 없이 바로, 칸은 비워짐
        await settingItem('New set').$('input').setValue('Trip');
        await settingItem('New set').$('button=Save current groups').click();
        await browser.waitUntil(async () => (await setNames()).join() === 'Trip', { timeoutMsg: 'the set was not saved' });
        await expect($('.modal-title=Save group set')).not.toBeExisting();
        await expect(settingItem('Trip').$('.setting-item-description')).toHaveText('1 groups · 1 tabs');
        await expect(settingItem('New set').$('input')).toHaveValue('');

        // Enter로도 저장
        await settingItem('New set').$('input').setValue('Home');
        await browser.keys(Key.Enter);
        await browser.waitUntil(async () => (await setNames()).join() === 'Trip,Home', { timeoutMsg: 'Enter did not save the set' });

        // 이름이 비었으면 저장하지 않고 알림
        await settingItem('New set').$('button=Save current groups').click();
        await browser.waitUntil(async () => (await $$('.notice').map(el => el.getText())).some(text => text.includes('Type a name for the set first.')), { timeoutMsg: 'no notice for an empty name' });
        expect(await setNames()).toEqual(['Trip', 'Home']);
    });

    it('opens a saved set and deletes it from the list', async function () {
        await resetWorkspace(['Alpha']);
        await browser.executeObsidian(async ({ plugins }) => {
            const plugin = plugins.tabGroups as unknown as { settings: { groupSets: unknown[] }; saveSettings(): Promise<void> };
            plugin.settings.groupSets = [{
                name: 'Trip',
                groups: [{ name: 'Plan', color: '#e03131', isCollapsed: false, tabs: [
                    { type: 'markdown', state: { file: 'Gamma.md' } },
                    { type: 'markdown', state: { file: 'Delta.md' } },
                ] }],
            }];
            await plugin.saveSettings();
        });
        await openSettings();
        await expect(settingItem('Trip').$('.setting-item-description')).toHaveText('1 groups · 2 tabs');

        await settingItem('Trip').$('button=Open').click();
        await inMainWindow(async () => {
            await label('Plan').waitForExist({ timeoutMsg: 'the set did not open' });
            await waitForMembers('Plan', ['Gamma', 'Delta']);
        });

        await settingItem('Trip').$('button=Delete set').click();
        // 💡 지우기 전에 확인 창 (#113)
        const confirm = $('(//div[contains(@class, "modal-container")])[last()]');
        await confirm.$('button=Delete').waitForDisplayed({ timeoutMsg: 'no confirmation before deleting the set' });
        await confirm.$('button=Delete').click();
        await browser.waitUntil(async () => (await setNames()).length === 0, { timeoutMsg: 'the set was not deleted' });
        await expect($('//div[contains(@class, "mod-settings")]//*[contains(text(), "No saved sets yet.")]')).toBeDisplayed();
        // 열린 탭은 그대로
        expect(await groupCount()).toBe(1);
    });

    // 💡 휴지통 (#113): 지운 그룹을 되살리거나 완전히 지움
    it('restores a deleted group from the trash, and deletes the rest permanently', async function () {
        await resetWorkspace(['Alpha', 'Beta', 'Gamma']);
        await createGroup('Alpha', 'Work');
        await createGroup('Beta', 'Play');
        await createGroup('Gamma', 'Old');
        await browser.executeObsidian(async ({ plugins }) => {
            const plugin = plugins.tabGroups as unknown as { groups: Map<string, unknown>; deleteGroup(id: string): Promise<void> };
            for (const id of [...plugin.groups.keys()]) await plugin.deleteGroup(id);
        });
        await openSettings();
        await expect(settingItem('Work').$('.setting-item-description')).toHaveText(expect.stringContaining('1 tab · deleted'));

        await settingItem('Work').$('button=Restore').click();
        await inMainWindow(() => waitForMembers('Work', ['Alpha']));
        // 💡 되살린 Work는 이제 그룹 목록에 있으니, 휴지통에 남았는지는 저장된 값으로 봄
        await browser.waitUntil(async () => !((await savedSetting('trash')) as { name: string }[]).some(entry => entry.name === 'Work'), { timeoutMsg: 'Work stayed in the trash' });

        // 💡 완전히 삭제와 휴지통 비우기는 되돌릴 수 없어서 확인
        const confirm = () => $('(//div[contains(@class, "modal-container")])[last()]');
        await settingItem('Play').$('button=Delete permanently').click();
        await confirm().$('button=Delete').waitForDisplayed({ timeoutMsg: 'no confirmation before deleting permanently' });
        await confirm().$('button=Delete').click();
        await browser.waitUntil(async () => !((await savedSetting('trash')) as { name: string }[]).some(entry => entry.name === 'Play'), { timeoutMsg: 'Play stayed in the trash' });

        await settingItem('Empty trash').$('button=Empty trash').click();
        await confirm().$('button=Delete').waitForDisplayed({ timeoutMsg: 'no confirmation before emptying the trash' });
        await confirm().$('button=Delete').click();
        await $('//div[contains(@class, "mod-settings")]//*[contains(text(), "The trash is empty.")]').waitForDisplayed({ timeoutMsg: 'the trash was not emptied' });
        expect(await savedSetting('trash')).toEqual([]);
    });

    // 💡 그룹 목록 자리: 세 칸짜리 스위치 (리본 버튼 | 끄기 | 사이드바 패널) (#109)
    it('chooses where the group list goes with a three-way switch', async function () {
        await resetWorkspace(['Alpha', 'Beta']);
        await createGroup('Alpha', 'Work');
        await openSettings();
        const option = (text: string) => settingItem('Group list').$(`button=${text}`);
        await expect(option('Off')).toHaveElementClass('is-active');

        await option('Ribbon button').click();
        await expect(option('Ribbon button')).toHaveElementClass('is-active');
        await expect(option('Off')).not.toHaveElementClass('is-active');
        expect(await savedSetting('groupList')).toBe('ribbon');
        await inMainWindow(() => expect($('.tab-group-list-ribbon')).toBeDisplayed());

        await option('Sidebar panel').click();
        expect(await savedSetting('groupList')).toBe('panel');
        await inMainWindow(async () => {
            await expect($('.tab-group-list-ribbon')).not.toBeDisplayed();
            await $('.tab-group-list-item').waitForExist({ timeoutMsg: 'no group list panel' });
        });

        await option('Off').click();
        expect(await savedSetting('groupList')).toBe('off');
        await inMainWindow(() => browser.waitUntil(async () => !(await $('.tab-group-list-item').isExisting()), { timeoutMsg: 'the panel stayed open' }));
    });
});
