import { $, $$, browser } from '@wdio/globals';
import { Key } from 'webdriverio';

// 💡 E2E 테스트가 같이 쓰는 동작: 탭과 그룹을 처음 상태로 돌리고, 사람처럼 클릭·입력합니다.

export const NOTES = ['Alpha', 'Beta', 'Gamma', 'Delta'];

// 💡 테스트에서 건드리는 플러그인 부분 (실제 객체는 옵시디언 안에 있음)
interface TabGroupsPlugin {
    groups: Map<string, unknown>;
    settings: Record<string, unknown>;
    applyGroupStyle(): void;
    reopen: { clear(): void };
    saveSettings(): Promise<void>;
}

export interface TabInfo {
    title: string;
    group: string | null;
    hidden: boolean;
    active: boolean;
}

// 💡 테스트를 시작한 옵시디언 메인 창 (팝아웃 창을 오간 뒤 돌아올 곳)
let mainWindow: string | null = null;

// 💡 열린 창을 닫고, 탭을 모두 닫고(팝아웃 창 포함) 그룹을 지운 뒤, 설정을 기본값(+ 바꿀 값)으로 돌리고 노트들을 차례로 엽니다.
export async function resetWorkspace(notes: string[] = NOTES, settings: Record<string, unknown> = {}) {
    mainWindow ??= await browser.getWindowHandle();
    await browser.switchToWindow(mainWindow);
    await waitForFirstFrame();
    while (await $('.modal-container').isExisting()) {
        await browser.keys(Key.Escape);
        await browser.pause(100);
    }
    await browser.executeObsidian(async ({ app, plugins }, notes, settings) => {
        const plugin = plugins.tabGroups as unknown as TabGroupsPlugin;
        const workspace = app.workspace;
        const leaves: { detach(): void }[] = [];
        // 💡 양옆 사이드바를 뺀 모든 탭 (편집 영역과 팝아웃 창)
        workspace.iterateAllLeaves(leaf => {
            const root = leaf.getRoot();
            if (root !== workspace.leftSplit && root !== workspace.rightSplit) leaves.push(leaf);
        });
        leaves.forEach(leaf => leaf.detach());
        plugin.groups.clear();
        // 💡 지난 테스트에서 닫은 탭이 닫은 탭 다시 열기로 열리지 않게
        (workspace as unknown as { undoHistory: unknown[] }).undoHistory.length = 0;
        plugin.reopen.clear();
        Object.assign(plugin.settings, { groupStyle: 'underline', labelTabCount: 'off', removeEmptyGroups: false, lockGroupedTabs: false, openInGroup: false, goToGroupedTab: false, suggestGroupName: false, tabMenuSubmenu: false, groupList: 'off', groupSets: [], trash: [] }, settings);
        plugin.applyGroupStyle();
        await (plugin as unknown as { groupList: { apply(): Promise<void> } }).groupList.apply(); // 💡 그룹 목록(리본 버튼·사이드바 패널)도 설정대로
        await plugin.saveSettings();
        for (const [i, name] of notes.entries()) {
            const file = app.vault.getFileByPath(`${name}.md`);
            if (file) await workspace.getLeaf(i === 0 ? false : 'tab').openFile(file);
        }
    }, notes, settings);
    await browser.waitUntil(async () => (await browser.getWindowHandles()).length === 1, { timeoutMsg: 'a pop-out window stayed open' });
    // 💡 탭 제목은 경로를 뺀 노트 이름 (Projects/Plan → Plan)
    const titles = notes.map(note => note.split('/').pop());
    await browser.waitUntil(async () => (await tabs()).map(tab => tab.title).join() === titles.join(), {
        timeoutMsg: `tabs didn't open: ${notes.join(', ')}`,
    });
    await waitForTabBar();
}

// 💡 탭 바의 애니메이션이 끝날 때까지 기다립니다. 옵시디언 1.15부터 탭을 열고 닫으면 탭 너비가 0.2초쯤 늘고 줄어,
// 그 사이에 잰 탭 가운데를 누르면 클릭할 때는 옆으로 밀린 탭의 닫기 버튼을 눌러 탭이 닫힙니다. (끌기 위치도 어긋남)
// 진단용 (커밋해 PR로 올리지만 병합하지 않음): 기다리는 조건은 그대로 두고, 무엇이 얼마나 돌았는지 기록
export const tabBarLog: string[] = [];

// 💡 막 켠 옵시디언은 첫 화면을 그리기 전이라 애니메이션 시계(document.timeline)가 0에 멈춰 있을 수 있음 (느린 CI에서 몇 초)
let firstFrameSeen = false;
async function waitForFirstFrame() {
    if (firstFrameSeen) return;
    const started = Date.now();
    await browser.waitUntil(() => browser.execute(() => Number(document.timeline.currentTime ?? 0) > 0), { timeout: 30000, interval: 50, timeoutMsg: 'Obsidian never drew its first frame' });
    firstFrameSeen = true;
    const took = Date.now() - started;
    if (took > 100) tabBarLog.push(`[diag] first frame after ${took}ms`);
}
let tabBarCalls = 0;
export async function waitForTabBar() {
    const call = ++tabBarCalls;
    const started = Date.now();
    let last: string[] = [];
    let polls = 0;
    const samples: string[] = [];
    // 화면이 그려지고 있는지: 문서 시간표(애니메이션 시계)와 실제 시간이 함께 가는지, 창이 보이고 초점이 있는지
    const clock = () => browser.execute(() => `timeline=${Math.round(Number(document.timeline.currentTime ?? -1))} now=${Math.round(performance.now())} focus=${document.hasFocus()} vis=${document.visibilityState} anims=${document.getAnimations().length}`);
    const describe = () => browser.execute(() => document.getAnimations().flatMap(animation => {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        if (!(target instanceof Element && (target.matches('.workspace-tab-header, .tab-group-label') || !!target.closest('.workspace-tab-header-container')))) return [];
        const timing = animation.effect?.getComputedTiming();
        const name = animation instanceof CSSAnimation ? `css-anim:${animation.animationName}` : animation instanceof CSSTransition ? `css-trans:${animation.transitionProperty}` : `script:${animation.id || '?'}`;
        return [`${name} on <${target.tagName.toLowerCase()} .${[...target.classList].join('.')}> state=${animation.playState} iter=${String(timing?.iterations)} dur=${String(timing?.duration)} t=${Math.round(Number(animation.currentTime ?? -1))} rate=${animation.playbackRate} hidden=${document.hidden} vis=${document.visibilityState}`];
    }));
    try {
        await browser.waitUntil(async () => {
            polls++;
            last = await describe();
            if (last.length > 0 && (polls === 1 || polls % 8 === 0)) samples.push(`@${Date.now() - started}ms ${await clock()} :: ${last.join(' | ')}`);
            return last.length === 0;
        }, { timeoutMsg: 'the tab bar kept animating' });
    } catch (e) {
        throw new Error(`[diag] call#${call} the tab bar kept animating after ${Date.now() - started}ms, ${polls} polls: ${samples.join(' || ')}`);
    }
    const took = Date.now() - started;
    if (took > 700) tabBarLog.push(`[diag] call#${call} settled after ${took}ms, ${polls} polls: ${samples.join(' || ')}`);
}

// 💡 탭을 골라 "새 창으로 옮기기" 명령으로 팝아웃 창을 엽니다. 팝아웃 창의 핸들을 돌려줍니다. (지금 창은 그대로)
export async function moveToNewWindow(title: string): Promise<string> {
    const current = await browser.getWindowHandle();
    await selectTab(title);
    await runCommand('Move current tab to new window');
    await browser.waitUntil(async () => (await browser.getWindowHandles()).length > 1, { timeoutMsg: 'no new window' });
    const popout = (await browser.getWindowHandles()).find(handle => handle !== current)!;
    await browser.switchToWindow(popout);
    await browser.waitUntil(async () => (await tabs()).some(info => info.title === title));
    await browser.switchToWindow(current);
    return popout;
}

// 💡 title 탭이 있는 탭 묶음(창)에 노트들을 새 탭으로 엽니다.
export async function openNextTo(title: string, notes: string[]) {
    await browser.executeObsidian(async ({ app }, title, notes) => {
        type Leaf = { parent: { children: unknown[] }; getDisplayText(): string };
        let anchor: Leaf | null = null;
        app.workspace.iterateAllLeaves(leaf => { if ((leaf as unknown as Leaf).getDisplayText() === title) anchor = leaf as unknown as Leaf; });
        const parent = (anchor as Leaf | null)?.parent;
        if (!parent) throw new Error(`No tab named ${title}`);
        for (const name of notes) {
            const file = app.vault.getFileByPath(`${name}.md`);
            if (file) await app.workspace.createLeafInParent(parent as never, parent.children.length).openFile(file);
        }
    }, title, notes);
}

// 💡 지금 창(메인 또는 팝아웃)의 편집 영역 탭 순서와 상태 (접힌 그룹의 탭도 포함, 사이드바 제외)
export async function tabs(): Promise<TabInfo[]> {
    return browser.execute(() => Array.from(document.querySelectorAll('.workspace-tab-header')).filter(el => !el.closest('.mod-sidedock')).map(el => ({
        title: el.querySelector('.workspace-tab-header-inner-title')?.textContent ?? '',
        group: el.getAttribute('data-tab-group-id'),
        hidden: el.classList.contains('tab-group-hidden'),
        active: el.classList.contains('is-active'),
    })));
}

export async function tab(title: string): Promise<TabInfo> {
    const found = (await tabs()).find(info => info.title === title);
    if (!found) throw new Error(`No tab named ${title}`);
    return found;
}

// 💡 지금 창의 탭 (테스트 노트 이름은 사이드바 탭 이름과 겹치지 않음)
export function tabHeader(title: string) {
    return $(`.workspace-tab-header[aria-label="${title}"]`);
}

// 💡 탭을 눌러 고르고, 정말 골라질 때까지 기다립니다. (CI처럼 느리면 클릭이 늦게 반영돼, 바로 실행한 명령이 앞의 탭에 적용됨)
export async function selectTab(title: string) {
    await waitForTabBar();
    await tabHeader(title).click();
    await browser.waitUntil(async () => (await tab(title)).active, { timeoutMsg: `${title} was not selected` });
}

export function label(name: string) {
    return $(`.tab-group-label*=${name}`);
}

export async function groupCount(): Promise<number> {
    return browser.executeObsidian(({ plugins }) => (plugins.tabGroups as unknown as TabGroupsPlugin).groups.size);
}

// 💡 명령 팔레트를 열어 이름으로 찾아 실행합니다. (단축키로 여는 것과 같음)
export async function runCommand(name: string) {
    await browser.keys([Key.Ctrl, 'p']);
    const input = $('.prompt-input');
    await input.waitForDisplayed();
    await input.setValue(name);
    await $('.suggestion-item.is-selected').waitForDisplayed();
    await browser.keys(Key.Enter);
}

// 💡 탭을 클릭해 고른 뒤 명령으로 그룹을 만들고, 창에 이름을 입력합니다.
export async function createGroup(title: string, name: string) {
    await selectTab(title);
    await runCommand('Tab Groups: Create tab group from the current tab');
    const input = $('.modal input[type="text"]');
    await input.waitForDisplayed();
    await browser.keys(name);
    await browser.keys(Key.Enter);
    await label(name).waitForExist();
}

// 💡 탭을 고른 뒤 명령으로 지금 있는 그룹에 넣습니다.
export async function addToGroup(title: string, name: string) {
    await selectTab(title);
    await runCommand('Tab Groups: Add the current tab to a group');
    await choose(name);
    await browser.waitUntil(async () => (await tab(title)).group !== null);
}

// 💡 고르기 창(그룹 고르기 등)에서 항목을 입력해 고릅니다.
export async function choose(text: string) {
    const input = $('.prompt-input');
    await input.waitForDisplayed();
    await input.setValue(text);
    await $('.suggestion-item.is-selected').waitForDisplayed();
    await browser.keys(Key.Enter);
}

export async function clickButton(text: string) {
    await $('.modal').$(`button=${text}`).click();
}

type WdioElement = ReturnType<typeof $>;

// 💡 탭이나 라벨을 끌어다 target 요소 너비의 at 비율 지점(0 = 왼쪽 끝, 1 = 오른쪽 끝)에 놓습니다.
// 🚨 ChromeDriver는 HTML5 드래그 중 dragover를 첫 한 번만 보내고 그 뒤 마우스 이동은 전달하지 않아,
// 실제 마우스 동작으로는 놓을 자리가 따라오지 않습니다. 그래서 사람이 끌 때와 같은 순서·좌표로
// 드래그 이벤트(dragstart → dragover 여러 번 → drop → dragend)를 페이지 안에서 보냅니다.
// 끌기 시작하면 끄는 탭이 숨고 자리 표시가 생겨 다른 탭 자리가 바뀝니다. 놓을 지점은 그 뒤에,
// 플러그인이 자리를 정할 때와 같은 기준(자리 표시를 뺀 배치, tab-drag.ts의 is-measuring)으로 잽니다.
export async function dragTo(source: WdioElement, target: WdioElement, at: number) {
    await waitForTabBar();
    await browser.execute(async (sourceEl: HTMLElement, targetEl: HTMLElement, at: number) => {
        const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
        const dataTransfer = new DataTransfer();
        const fire = (type: string, el: Element, x: number, y: number) => el.dispatchEvent(new DragEvent(type, {
            bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer,
        }));

        const s = sourceEl.getBoundingClientRect();
        const start = { x: s.left + s.width / 2, y: s.top + s.height / 2 };
        fire('dragstart', sourceEl, start.x, start.y);
        fire('dragover', sourceEl, start.x, start.y);
        await wait(50);

        const placeholder = document.querySelector('.tab-group-drag-placeholder');
        placeholder?.classList.add('is-measuring');
        const r = targetEl.getBoundingClientRect();
        placeholder?.classList.remove('is-measuring');
        const end = { x: r.left + r.width * at, y: r.top + r.height / 2 };

        // 사이를 몇 걸음에 나눠 지나가며, 그때마다 커서 아래 요소에 dragover
        let under: Element = sourceEl;
        for (let i = 1; i <= 5; i++) {
            const x = start.x + (end.x - start.x) * i / 5;
            under = document.elementFromPoint(x, end.y) ?? under;
            fire('dragover', under, x, end.y);
            await wait(30);
        }
        fire('drop', under, end.x, end.y);
        fire('dragend', sourceEl, end.x, end.y);
    }, (await source.getElement()) as unknown as HTMLElement, (await target.getElement()) as unknown as HTMLElement, at);
    await browser.pause(200);
}

// 💡 끄는 도중의 화면을 보려고, 끌기를 시작·이동·끝내기로 나눠 보냅니다. (드롭하지 않고 끝내면 아무 데도 옮기지 않음)
export async function startDrag(source: WdioElement) {
    await waitForTabBar();
    await browser.execute((sourceEl: HTMLElement) => {
        const r = sourceEl.getBoundingClientRect();
        const init = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, dataTransfer: new DataTransfer() };
        (window as unknown as { e2eDrag: { source: HTMLElement; dataTransfer: DataTransfer } }).e2eDrag = { source: sourceEl, dataTransfer: init.dataTransfer };
        sourceEl.dispatchEvent(new DragEvent('dragstart', init));
        sourceEl.dispatchEvent(new DragEvent('dragover', init));
    }, (await source.getElement()) as unknown as HTMLElement);
    await browser.pause(50);
}

// 💡 끌고 있는 것을 target 요소 너비의 at 비율 지점 위로 옮깁니다. (dragTo처럼 자리 표시를 뺀 배치로 잼)
export async function dragOver(target: WdioElement, at: number) {
    await browser.execute((targetEl: HTMLElement, at: number) => {
        const placeholder = document.querySelector('.tab-group-drag-placeholder');
        placeholder?.classList.add('is-measuring');
        const r = targetEl.getBoundingClientRect();
        placeholder?.classList.remove('is-measuring');
        const x = r.left + r.width * at, y = r.top + r.height / 2;
        const { dataTransfer } = (window as unknown as { e2eDrag: { dataTransfer: DataTransfer } }).e2eDrag;
        (document.elementFromPoint(x, y) ?? targetEl).dispatchEvent(new DragEvent('dragover', {
            bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer,
        }));
    }, (await target.getElement()) as unknown as HTMLElement, at);
    await browser.pause(50);
}

// 💡 놓지 않고 끌기를 끝냅니다. (Esc로 취소한 것과 같음)
export async function cancelDrag() {
    await browser.execute(() => {
        const { source, dataTransfer } = (window as unknown as { e2eDrag: { source: HTMLElement; dataTransfer: DataTransfer } }).e2eDrag;
        source.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, composed: true, dataTransfer }));
    });
    await browser.pause(100);
}

// 💡 편집 영역의 창(탭 묶음)마다 탭 제목들 (왼쪽·위쪽 창부터)
export async function panes(): Promise<string[][]> {
    return browser.execute(() => Array.from(document.querySelectorAll('.workspace-split.mod-root .workspace-tabs'))
        .map(pane => Array.from(pane.querySelectorAll('.workspace-tab-header'))
            .map(el => el.querySelector('.workspace-tab-header-inner-title')?.textContent ?? ''))
        .filter(titles => titles.length > 0));
}

// 💡 index번째 창에서 지금 보이는 편집 화면
export function paneContent(index: number) {
    return $$('.workspace-split.mod-root .workspace-tabs')[index]!.$('.workspace-leaf:not([style*="display: none"])');
}

// 💡 노트를 오른쪽에 새 창(분할)으로 엽니다.
export async function openInSplit(name: string) {
    await browser.executeObsidian(async ({ app }, name) => {
        const file = app.vault.getFileByPath(`${name}.md`);
        if (file) await app.workspace.getLeaf('split', 'vertical').openFile(file);
    }, name);
    await browser.waitUntil(async () => (await panes()).length === 2, { timeoutMsg: 'the split did not open' });
}

// 💡 지금 창의 탭이나 라벨(source 선택자)을 끌어 다른 창(targetWindow)의 target 요소 at 비율 지점에 놓습니다.
// 창마다 문서가 달라서, 끌기 시작(dragstart)과 끝(dragend)은 출발 창에서, 지나가기(dragover)와 놓기(drop)는 도착 창에서 보냅니다.
export async function dragToWindow(source: string, targetWindow: string, target: string, at: number) {
    const sourceWindow = await browser.getWindowHandle();
    await waitForTabBar();
    await browser.execute((source: string) => {
        const el = document.querySelector(source);
        if (!el) throw new Error(`No ${source}`);
        const r = el.getBoundingClientRect();
        (window as unknown as { e2eDragSource: Element }).e2eDragSource = el;
        el.dispatchEvent(new DragEvent('dragstart', {
            bubbles: true, cancelable: true, composed: true,
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, dataTransfer: new DataTransfer(),
        }));
    }, source);
    await browser.pause(50);
    await browser.switchToWindow(targetWindow);
    await browser.execute(async (target: string, at: number) => {
        const el = document.querySelector(target);
        if (!el) throw new Error(`No ${target}`);
        const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
        const dataTransfer = new DataTransfer();
        const fire = (type: string, x: number, y: number) => {
            const under = document.elementFromPoint(x, y) ?? el;
            under.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer }));
        };
        const r = el.getBoundingClientRect();
        const x = r.left + r.width * at, y = r.top + r.height / 2;
        fire('dragenter', x, y);
        for (let i = 0; i < 3; i++) {
            fire('dragover', x, y);
            await wait(30);
        }
        fire('drop', x, y);
    }, target, at);
    await browser.switchToWindow(sourceWindow);
    await browser.execute(() => {
        // 💡 끌던 요소로 보냄 (라벨은 자기 dragend로 정리). 놓는 사이 화면에서 빠졌으면 창에서 듣는 쪽을 위해 문서에도 보냄
        const el = (window as unknown as { e2eDragSource: Element }).e2eDragSource;
        el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, composed: true }));
        if (!el.isConnected) document.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, composed: true }));
    });
    await browser.pause(200);
}

export async function titles(): Promise<string[]> {
    return (await tabs()).map(info => info.title);
}

// 💡 그룹의 탭이 기대한 대로 될 때까지 기다립니다. (라벨이 먼저 그려지고 탭은 조금 뒤에 열릴 수 있음)
export async function waitForMembers(name: string, expected: string[]) {
    await browser.waitUntil(async () => (await members(name)).join() === expected.join(), {
        timeoutMsg: `${name}: expected ${expected.join(', ')}, got ${(await members(name)).join(', ')}`,
    });
}

// 💡 그룹 이름 → 그 그룹의 탭 제목들 (탭 바 순서)
export async function members(name: string): Promise<string[]> {
    const groupId = await browser.executeObsidian(({ plugins }, name) => {
        const groups = (plugins.tabGroups as unknown as { groups: Map<string, { name: string }> }).groups;
        return [...groups.entries()].find(([, group]) => group.name === name)?.[0] ?? null;
    }, name);
    return (await tabs()).filter(info => info.group !== null && info.group === groupId).map(info => info.title);
}
