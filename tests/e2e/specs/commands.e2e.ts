import { browser, expect } from '@wdio/globals';
import { addToGroup, choose, createGroup, label, resetWorkspace, runCommand, tab, tabs, selectTab, waitForMembers } from '../helpers';

// 💡 명령 팔레트로 그룹 여러 개를 다루는 명령들
// 시작: [Work] Alpha Beta | [Play] Gamma | Delta
describe('commands', function () {
    beforeEach(async function () {
        await resetWorkspace();
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await createGroup('Gamma', 'Play');
        await selectTab('Delta');
    });

    async function active(): Promise<string | undefined> {
        return (await tabs()).find(info => info.active)?.title;
    }

    it('collapses and expands all groups', async function () {
        await runCommand('Tab Groups: Collapse all groups');
        await browser.waitUntil(async () => (await tab('Alpha')).hidden && (await tab('Gamma')).hidden, { timeoutMsg: 'not every group collapsed' });
        await expect(label('Work')).toHaveElementClass('is-collapsed');
        await expect(label('Play')).toHaveElementClass('is-collapsed');
        expect(await active()).toBe('Delta');

        await runCommand('Tab Groups: Expand all groups');
        await browser.waitUntil(async () => (await tabs()).every(info => !info.hidden), { timeoutMsg: 'not every group expanded' });
        await expect(label('Work')).not.toHaveElementClass('is-collapsed');
        await expect(label('Play')).not.toHaveElementClass('is-collapsed');
    });

    it('goes to the next and the previous group, wrapping around', async function () {
        // Delta 뒤에는 그룹이 없으니 맨 앞 그룹으로
        await runCommand('Tab Groups: Go to the next group');
        await browser.waitUntil(async () => (await active()) === 'Alpha', { timeoutMsg: 'did not go to Work' });
        await runCommand('Tab Groups: Go to the next group');
        await browser.waitUntil(async () => (await active()) === 'Gamma', { timeoutMsg: 'did not go to Play' });
        await runCommand('Tab Groups: Go to the previous group');
        await browser.waitUntil(async () => (await active()) === 'Alpha', { timeoutMsg: 'did not go back to Work' });
        // 맨 앞에서 이전으로 가면 맨 뒤 그룹으로
        await runCommand('Tab Groups: Go to the previous group');
        await browser.waitUntil(async () => (await active()) === 'Gamma', { timeoutMsg: 'did not wrap to Play' });
    });

    it('expands a collapsed group when going to it', async function () {
        await label('Play').click();
        await browser.waitUntil(async () => (await tab('Gamma')).hidden);
        await selectTab('Alpha');

        await runCommand('Tab Groups: Go to the next group');
        await browser.waitUntil(async () => (await active()) === 'Gamma', { timeoutMsg: 'did not go to Play' });
        await expect(label('Play')).not.toHaveElementClass('is-collapsed');
        expect((await tab('Gamma')).hidden).toBe(false);
    });

    it("hides the current tab's group", async function () {
        await selectTab('Beta');
        await runCommand("Tab Groups: Hide the current tab's group");

        await browser.waitUntil(async () => !(await tabs()).some(info => info.title === 'Alpha' || info.title === 'Beta'), { timeoutMsg: 'the group was not hidden' });
        await expect(label('Work')).not.toBeExisting();
        // 💡 숨긴 그룹은 다시 열 수 있음
        await runCommand('Tab Groups: Reopen a hidden group');
        await choose('Work');
        await browser.waitUntil(async () => (await tabs()).some(info => info.title === 'Alpha'), { timeoutMsg: 'the hidden group did not reopen' });
    });
});

// 💡 옵시디언 CLI 명령 (1.12.2부터): "obsidian tab-groups:new-tab group=Work"가 부르는 처리기를 직접 부름
describe('CLI', function () {
    // 💡 옵시디언이 CLI 명령을 모아 두는 곳 (app.cli.handlers). 옛 버전엔 없음
    const runCli = (command: string, params: Record<string, string>) => browser.executeObsidian(async ({ app }, command, params) => {
        const cli = (app as unknown as { cli?: { handlers: Map<string, { handler(params: Record<string, string>): string | Promise<string> }> } }).cli;
        const entry = cli?.handlers.get(command);
        return entry ? await entry.handler(params) : null;
    }, command, params);

    beforeEach(async function () {
        await resetWorkspace();
        await createGroup('Alpha', 'Work');
        await addToGroup('Beta', 'Work');
        await createGroup('Gamma', 'Play');
        await selectTab('Delta');
    });

    it('opens a new tab at the end of the named group, even from a tab outside it', async function () {
        if (!(await browser.executeObsidian(({ app }) => 'cli' in app))) this.skip(); // 💡 1.12.2 전에는 CLI가 없음
        expect(await runCli('tab-groups:new-tab', { group: 'Work' })).toBe('Opened a new tab in "Work".');
        await waitForMembers('Work', ['Alpha', 'Beta', 'New tab']);
        expect((await tab('New tab')).active).toBe(true);
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Beta', 'New tab', 'Gamma', 'Delta']);
    });

    it('says what went wrong when the group is missing or hidden', async function () {
        if (!(await browser.executeObsidian(({ app }) => 'cli' in app))) this.skip();
        expect(await runCli('tab-groups:new-tab', { group: 'Nope' })).toBe('No group named "Nope". Groups: Work, Play');
        expect(await runCli('tab-groups:new-tab', { group: 'true' })).toBe('Give the group name, for example: group=Work');
        await selectTab('Gamma');
        await runCommand("Tab Groups: Hide the current tab's group");
        await browser.waitUntil(async () => !(await tabs()).some(info => info.title === 'Gamma'), { timeoutMsg: 'Play was not hidden' });
        expect(await runCli('tab-groups:new-tab', { group: 'Play' })).toBe('The group "Play" is hidden. Reopen it first.');
        expect((await tabs()).map(info => info.title)).toEqual(['Alpha', 'Beta', 'Delta']);
    });
});
