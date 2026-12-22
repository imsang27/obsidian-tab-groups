// Picks the E2E spec files a pull request needs, from the files it changes. Used by the quick E2E check on pull requests
// (.github/workflows/e2e.yml). The full suite still runs before merging (.github/workflows/e2e-full.yml) and on main.
//
//   node scripts/e2e-select.mjs <changed file>...   prints the --spec arguments, "all", or nothing (no E2E needed)
//
// 💡 When you add a source file or a spec, add it to SOURCES below. A source file that isn't listed runs every spec,
// so forgetting it costs time, not coverage.

// Files every spec depends on: the plugin's core, the test setup, and anything that changes what is built or installed
const EVERYTHING = [
    /^src\/main\.ts$/,
    /^src\/internal\.ts$/,
    /^src\/settings\.ts$/,
    /^src\/group-layout\.ts$/,
    /^src\/tab-group-rules\.ts$/,
    /^src\/i18n\/index\.ts$/,
    /^src\/i18n\/locales\/en\.json$/, // 💡 the tests find buttons and menu items by their English text
    /^styles\.css$/,
    /^manifest\.json$/,
    /^package(-lock)?\.json$/,
    /^tsconfig\.json$/,
    /^esbuild\.config\.mjs$/,
    /^wdio\.conf\.mts$/,
    /^\.npmrc$/,
    /^tests\/e2e\/(helpers\.ts|tsconfig\.json)$/,
    /^tests\/e2e\/(vault|plugins)\//,
    /^\.github\/workflows\/e2e(-full)?\.yml$/,
    /^scripts\/e2e-select\.mjs$/,
];

// Source file → the specs that exercise it (spec names without .e2e.ts)
export const SOURCES = {
    'src/cli.ts': ['commands'],
    'src/commands.ts': ['commands', 'groups', 'sets', 'trash'],
    'src/explorer-open.ts': ['explorer'],
    'src/group-actions.ts': ['commands', 'groups', 'settings-tab', 'trash'],
    'src/group-drag.ts': ['drag', 'panes', 'popout'],
    'src/group-drop.ts': ['drag', 'panes', 'popout'],
    'src/group-labels.ts': ['commands', 'groups', 'style'],
    'src/group-list.ts': ['group-list', 'settings-tab'],
    'src/group-lock.ts': ['explorer', 'groups'],
    'src/group-sets.ts': ['sets', 'settings-tab'],
    'src/group-style.ts': ['settings', 'style'],
    'src/group-trash.ts': ['settings-tab', 'trash'],
    'src/group-trash-rules.ts': ['settings-tab', 'trash'],
    'src/hidden-tab-activate.ts': ['commands', 'groups', 'move'],
    'src/hidden-tab-skip.ts': ['commands', 'groups', 'move'],
    'src/reopen-closed.ts': ['reopen', 'trash'],
    'src/saved-tabs.ts': ['reopen', 'restore', 'sets'],
    'src/settings-tab.ts': ['settings', 'settings-tab'],
    'src/stacked-drag.ts': ['stacked'],
    'src/stacked-order.ts': ['stacked'],
    'src/stacked-tab-drag.ts': ['stacked'],
    'src/stacked-tabs.ts': ['stacked'],
    'src/tab-drag.ts': ['drag', 'panes', 'popout'],
    'src/tab-menu.ts': ['groups', 'vertical-tabs'],
    'src/tab-move.ts': ['move'],
    'src/vertical-tabs.ts': ['vertical-tabs'],
    'src/vertical-tabs-drag.ts': ['vertical-tabs'],
    'src/ui/color-palette.ts': ['groups', 'settings-tab'],
    'src/ui/group-modals.ts': ['groups', 'sets', 'settings-tab', 'trash'],
};

/**
 * @param {string[]} changed paths relative to the repository root, with forward slashes
 * @returns {'all' | string[]} 'all', or the spec names to run (empty: no E2E needed)
 */
export function selectSpecs(changed) {
    const specs = new Set();
    for (const file of changed) {
        if (EVERYTHING.some(pattern => pattern.test(file))) return 'all';
        const spec = /^tests\/e2e\/specs\/(.+)\.e2e\.ts$/.exec(file);
        if (spec) {
            specs.add(spec[1]);
            continue;
        }
        if (SOURCES[file]) {
            SOURCES[file].forEach(name => specs.add(name));
            continue;
        }
        // 💡 the tests run in English, so other languages need no E2E (en.json is in EVERYTHING above)
        if (/^src\/i18n\/locales\/[^/]+\.json$/.test(file)) continue;
        // 💡 other source files (a new module, say) aren't mapped yet: run everything to be safe
        if (file.startsWith('src/')) return 'all';
        // README, docs, other locales, other workflows: no E2E needed
    }
    return [...specs].sort();
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('e2e-select.mjs')) {
    const result = selectSpecs(process.argv.slice(2));
    if (result === 'all') console.log('all');
    else if (result.length > 0) console.log(result.map(name => `--spec tests/e2e/specs/${name}.e2e.ts`).join(' '));
}
