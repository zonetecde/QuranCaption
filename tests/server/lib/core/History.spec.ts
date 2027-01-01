import { describe, expect, it, vi } from 'vitest';
import { History } from '$lib/core/History';

describe('session history', () => {
	it('forgets evicted session values when clearing history', () => {
		const history = new History();
		const data = history.observe({ text: 'initial' });
		const session = {};
		for (let i = 0; i <= 100; i++)
			history.track('edit', () => (data.text = String(i)), { session });
		history.clear();
		history.cancelSession(session);
		expect(data.text).toBe('100');
		expect(history.canUndo).toBe(false);
	});

	it('cancels only fields untouched by another session beyond the undo limit', () => {
		const history = new History();
		const data = history.observe({ text: 'initial', note: '', zoom: 0 });
		const session = {};
		history.track(
			'edit',
			() => {
				data.text = 'draft';
				data.note = 'draft note';
			},
			{ session }
		);
		history.track('correction', () => (data.text = 'approved'), { session: {} });
		for (let i = 0; i < 100; i++) history.track('zoom', () => data.zoom++);
		history.cancelSession(session);
		expect(data).toEqual({ text: 'approved', note: '', zoom: 100 });
		expect(history.undo()).toBe(true);
		expect(data).toEqual({ text: 'approved', note: 'draft note', zoom: 100 });
		expect(history.redo()).toBe(true);
		expect(data).toEqual({ text: 'approved', note: '', zoom: 100 });
	});

	it('does not visit unrelated clips, preserves references and merges nested gestures', () => {
		const history = new History();
		const unrelated = vi.fn(() => {
			throw new Error('Unrelated subtree');
		});
		const data = history.observe({
			clips: [{ id: 1, start: 0, end: 90 }],
			get other() {
				return unrelated();
			}
		});
		const original = data.clips[0];
		history.begin('trim');
		original.end = 40;
		history.track('split', () => data.clips.push({ id: 2, start: 40, end: 90 }));
		const second = data.clips[1];
		history.begin('cancelled drag');
		data.clips[1].start = 39;
		data.clips.splice(0, 1);
		history.cancel();
		expect(second.start).toBe(40);
		expect(history.canUndo).toBe(false);
		history.commit();
		expect(history.undo()).toBe(true);
		expect(data.clips).toEqual([{ id: 1, start: 0, end: 90 }]);
		expect(data.clips[0]).toBe(original);
		expect(history.undo()).toBe(false);
		expect(history.redo()).toBe(true);
		expect(data.clips[1]).toBe(second);
		expect(unrelated).not.toHaveBeenCalled();
	});

	it('restores undefined, removed keys, array truncation, holes and newly assigned children', () => {
		const history = new History();
		const data = history.observe({
			translations: { en: undefined } as Record<string, string | undefined>,
			words: [1, 2, 3],
			child: { id: 4 }
		});
		const child = data.child;
		history.track('replace', () => {
			delete data.translations.en;
			data.translations.fr = 'test';
			data.words.length = 1;
			data.words[4] = 5;
			data.child = { id: 5 };
			data.child.id = 6;
		});
		expect(history.undo()).toBe(true);
		expect(data.translations).toStrictEqual({ en: undefined });
		expect(data.words).toStrictEqual([1, 2, 3]);
		expect(data.child).toBe(child);
		expect(history.redo()).toBe(true);
		expect(data.child.id).toBe(6);
		expect(data.translations).toStrictEqual({ fr: 'test' });
		expect(data.words.length).toBe(5);
		expect(1 in data.words).toBe(false);
		expect(data.words[4]).toBe(5);
	});

	it('rolls back exceptions and cancellations without losing redo, including nested changes', async () => {
		const history = new History();
		const data = history.observe({ volume: 10 });
		history.track('edit', () => (data.volume = 12));
		history.undo();
		expect(() =>
			history.track('fail', () => {
				data.volume = 24;
				history.track('nested', () => (data.volume = 60));
				throw new Error('stop');
			})
		).toThrow('stop');
		expect(data.volume).toBe(10);
		const valid = history.checkpoint();
		await expect(Promise.reject(new Error('cancel'))).rejects.toThrow('cancel');
		expect(valid()).toBe(true);
		history.begin('drag');
		data.volume = 22;
		history.cancel();
		expect(data.volume).toBe(10);
		history.track('no-op', () => {
			data.volume = 12;
			data.volume = 10;
		});
		expect(history.dirty).toBe(false);
		expect(history.redo()).toBe(true);
		expect(data.volume).toBe(12);
	});

	it('tracks the saved revision across undo, redo, late saves and branches', () => {
		const history = new History();
		const data = history.observe({ zoom: 1 });
		history.track('edit', () => (data.zoom = 2));
		const written = history.revision;
		history.track('next', () => (data.zoom = 3));
		history.markSaved(written);
		expect(history.dirty).toBe(true);
		history.undo();
		expect(history.dirty).toBe(false);
		history.undo();
		expect(history.dirty).toBe(true);
		history.redo();
		expect(history.dirty).toBe(false);
		history.undo();
		history.track('branch', () => (data.zoom = 4));
		expect(history.redo()).toBe(false);
		expect(history.dirty).toBe(true);
	});

	it('counts writes for autosave including unrecorded changes, cancellation and undo', () => {
		const history = new History();
		const data = history.observe({ name: 'a' });
		data.name = 'a';
		expect(history.mutation).toBe(0);
		data.name = 'b';
		expect(history.mutation).toBe(1);
		history.track('edit', () => (data.name = 'c'));
		const pending = history.mutation;
		history.undo();
		expect(history.mutation).toBeGreaterThan(pending);
		history.begin('drag');
		data.name = 'd';
		const edited = history.mutation;
		history.cancel();
		expect(history.mutation).toBeGreaterThan(edited);
	});

	it('treats a dictionary and its observed reference as the same value', () => {
		const history = new History();
		const data = history.observe({ style: { size: 10 } });
		const original = data.style;
		history.track('self', () => {
			data.style = original;
		});
		expect(history.mutation).toBe(0);
		history.track('restore', () => {
			data.style = { size: 12 };
			data.style = original;
		});
		expect(history.canUndo).toBe(false);
		expect(history.dirty).toBe(false);
	});

	it('does not close a new transaction when an old task completes', async () => {
		const history = new History();
		const data = history.observe({ text: 'a' });
		const valid = history.checkpoint();
		const stale = Promise.resolve('b').then((value) => {
			if (valid()) history.track('old', () => (data.text = value));
		});
		history.clear();
		history.begin('new');
		data.text = 'c';
		await stale;
		expect(history.inTransaction).toBe(true);
		history.cancel();
		expect(data.text).toBe('a');
	});
	it('keeps an independent manual change when the pending operation fails', async () => {
		const history = new History();
		const data = history.observe({ text: 'initial', volume: 0 });
		const valid = history.checkpoint();
		const remote = new Promise<number>((_, reject) => {
			queueMicrotask(() => reject(new Error('offline')));
		});
		const failure = remote.then((value) => {
			if (valid()) history.track('remote', () => (data.volume = value));
		});
		history.track('manual', () => (data.text = 'manual'));
		await expect(failure).rejects.toThrow('offline');
		expect(data).toEqual({ text: 'manual', volume: 0 });
		expect(history.undo()).toBe(true);
		expect(data.text).toBe('initial');
		expect(history.redo()).toBe(true);
		expect(data.text).toBe('manual');
	});
	it('invalidates a pending result after direct writes, undo, cancel and a competing result', () => {
		const history = new History();
		const data = history.observe({ text: 'a' });
		const direct = history.checkpoint();
		data.text = 'manual';
		expect(direct()).toBe(false);
		const first = history.checkpoint();
		const second = history.checkpoint();
		if (first()) history.track('first', () => (data.text = 'result'));
		expect(second()).toBe(false);
		history.undo();
		expect(second()).toBe(false);
		expect(data.text).toBe('manual');
		const pending = history.checkpoint();
		history.begin('drag');
		const during = history.checkpoint();
		expect(pending()).toBe(false);
		data.text = 'drag';
		history.cancel();
		expect(pending()).toBe(false);
		expect(during()).toBe(false);
		expect(history.canRedo).toBe(true);
	});
});

it('refuses a delayed gesture update in a different gesture with the same revision', () => {
	const history = new History();
	history.begin('move');
	const current = history.checkpoint(true);
	expect(current()).toBe(true);
	history.cancel();
	history.begin('move');
	expect(current()).toBe(false);
	history.cancel();
});
