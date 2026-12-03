import { browser } from '@wdio/globals';
import { addToGroup, createGroup, resetWorkspace, selectTab, tabBarLog } from '../helpers';

// 진단용: commands.e2e.ts와 같은 준비를 새로 켠 옵시디언에서 되풀이
describe('probe', function () {
    afterEach(function () {
        // eslint-disable-next-line no-console
        console.log(`[diag] ${tabBarLog.splice(0).join(' ; ') || 'all settled fast'}`);
    });
    for (let round = 0; round < 3; round++) {
        it(`prepares like the commands spec (${round})`, async function () {
            await resetWorkspace();
            await createGroup('Alpha', 'Work');
            await addToGroup('Beta', 'Work');
            await createGroup('Gamma', 'Play');
            await selectTab('Delta');
            await browser.pause(100);
        });
    }
});
