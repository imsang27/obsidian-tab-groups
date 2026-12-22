import { describe, expect, it } from 'vitest';
import { TRASH_MAX, TrashedGroup, addToTrash, pruneTrash } from '../src/group-trash-rules';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 10, 29);
const entry = (id: string, daysAgo: number): TrashedGroup => ({
    id,
    name: id,
    color: '#e03131',
    tabs: [{ type: 'markdown', state: { file: `${id}.md` } }],
    deletedAt: now - daysAgo * DAY,
});

describe('pruneTrash', () => {
    it('keeps groups deleted less than 7 days ago', () => {
        const kept = pruneTrash([entry('a', 0), entry('b', 6.9)], now);
        expect(kept.map(item => item.id)).toEqual(['a', 'b']);
    });

    it('drops groups deleted 7 or more days ago', () => {
        const kept = pruneTrash([entry('a', 1), entry('b', 7), entry('c', 30)], now);
        expect(kept.map(item => item.id)).toEqual(['a']);
    });

    it('keeps only the newest 15', () => {
        const entries = Array.from({ length: 20 }, (_, i) => entry(`g${i}`, i * 0.1));
        const kept = pruneTrash(entries, now);
        expect(kept).toHaveLength(TRASH_MAX);
        expect(kept[0]!.id).toBe('g0');
        expect(kept[TRASH_MAX - 1]!.id).toBe('g14');
    });
});

describe('addToTrash', () => {
    it('puts the new group first', () => {
        const trash = addToTrash([entry('old', 1)], entry('new', 0), now);
        expect(trash.map(item => item.id)).toEqual(['new', 'old']);
    });

    it('keeps one entry for a group deleted again', () => {
        const trash = addToTrash([entry('a', 2), entry('b', 1)], entry('a', 0), now);
        expect(trash.map(item => item.id)).toEqual(['a', 'b']);
        expect(trash[0]!.deletedAt).toBe(now);
    });

    it('drops the oldest when the 16th group comes in', () => {
        const full = Array.from({ length: TRASH_MAX }, (_, i) => entry(`g${i}`, 1 + i * 0.1));
        const trash = addToTrash(full, entry('new', 0), now);
        expect(trash).toHaveLength(TRASH_MAX);
        expect(trash[0]!.id).toBe('new');
        expect(trash.map(item => item.id)).not.toContain(`g${TRASH_MAX - 1}`);
    });
});
