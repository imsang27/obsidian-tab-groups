/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { SOURCES, selectSpecs } from '../scripts/e2e-select.mjs';

// 💡 지금 있는 소스 파일과 테스트 파일 (불러오지 않고 이름만)
const sourceFiles = Object.keys(import.meta.glob('../src/**/*.ts')).map(path => path.replace('../', ''));
const specNames = new Set(Object.keys(import.meta.glob('./e2e/specs/*.e2e.ts')).map(path => path.replace('./e2e/specs/', '').replace('.e2e.ts', '')));

// 💡 PR의 빠른 E2E 검사가 바뀐 파일에 맞는 테스트 파일만 고르는지 (병합 전에는 전체를 돌림)
describe('selectSpecs', function () {
    it('runs the specs that exercise a changed source file', function () {
        expect(selectSpecs(['src/group-trash.ts'])).toEqual(['settings-tab', 'trash']);
    });

    it('runs a changed spec file on its own', function () {
        expect(selectSpecs(['tests/e2e/specs/drag.e2e.ts'])).toEqual(['drag']);
    });

    it('merges the specs of several files without duplicates', function () {
        expect(selectSpecs(['src/tab-move.ts', 'src/hidden-tab-skip.ts', 'tests/e2e/specs/move.e2e.ts'])).toEqual(['commands', 'groups', 'move']);
    });

    it('runs everything when the core, the test setup or the build changes', function () {
        for (const file of ['src/main.ts', 'src/group-layout.ts', 'tests/e2e/helpers.ts', 'package-lock.json', 'styles.css', 'src/i18n/locales/en.json', 'wdio.conf.mts', '.github/workflows/e2e-full.yml']) {
            expect(selectSpecs([file]), file).toBe('all');
        }
    });

    it('runs everything for a source file that isn\'t mapped yet', function () {
        expect(selectSpecs(['src/brand-new-module.ts'])).toBe('all');
    });

    it('runs nothing for docs, other languages and other workflows', function () {
        expect(selectSpecs(['README.md', 'docs/readme-ko.md', 'src/i18n/locales/ko.json', '.github/workflows/lint.yml'])).toEqual([]);
    });

    // 💡 표가 실제 파일과 맞는지: 없는 소스 파일이나 없는 테스트 파일을 가리키면 그 테스트가 안 돌아 놓침
    it('maps only source files and specs that exist', function () {
        expect(sourceFiles.length).toBeGreaterThan(20);
        expect(specNames.size).toBeGreaterThan(10);
        for (const [file, names] of Object.entries(SOURCES)) {
            expect(sourceFiles, file).toContain(file);
            for (const name of names) expect(specNames.has(name), `${file} → ${name}`).toBe(true);
        }
    });

    // 💡 새 소스 파일을 표에 넣는 걸 잊으면 모든 테스트가 돌아 느려지기만 하지만, 잊은 걸 알 수 있게 목록으로 확인
    it('lists every source file, either in the table or as a core file', function () {
        const core = ['src/main.ts', 'src/internal.ts', 'src/settings.ts', 'src/group-layout.ts', 'src/tab-group-rules.ts', 'src/i18n/index.ts'];
        for (const file of sourceFiles.filter(file => !core.includes(file))) expect(Object.keys(SOURCES), file).toContain(file);
    });
});
