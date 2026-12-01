/**
 * `src/airtable-fetcher.ts` 的用例 —— URL 解析、API URL 拼接、文件名清洗，
 * 以及 fetchData / 分页拉取的可观测输出（URL 与 header）。
 *
 * 注意 §2.5 的三条「现状行为」此处只做特征化记录、不修：
 * - `?view=xxx` 会被吃进 tableId（正则 `[^\/]+` 未排除 `?`）；
 * - `value !== 99` 永远为真，所以「All notes」也会生成 `<= 9999`；
 * - catch 分支不推进 offset，fetch 持续抛错会死循环 —— 不为该分支写会自动重复的用例。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { AirtableFetcher } = await jiti.import('../src/airtable-fetcher.ts');
const { DEFAULT_FIELD_NAMES } = await jiti.import('../src/attachment-fields.ts');
const { FuzzySuggestModal } = await jiti.import('obsidian');

function makeFetcher(overrides = {}) {
	const source = {
		name: 'Demo',
		url: 'https://airtable.com/appABC/tblDEF/viwGHI',
		apiKey: 'SECRET',
		path: 'Notes',
		willExport: true,
		...overrides,
	};
	return new AirtableFetcher(source, { vault: {} });
}

/** 打桩 global.fetch 并记录每次调用，responses 用尽后复用最后一项。 */
function stubFetch(responses) {
	const calls = [];
	let i = 0;
	const original = global.fetch;
	global.fetch = async (url, opts) => {
		calls.push({ url, opts });
		const data = responses[Math.min(i++, responses.length - 1)];
		return { json: async () => data };
	};
	return { calls, restore: () => { global.fetch = original; } };
}

test('extractAirtableIds：带 view 的 https URL 三项齐全', () => {
	assert.deepEqual(
		makeFetcher().extractAirtableIds('https://airtable.com/appABC/tblDEF/viwGHI'),
		{ baseId: 'appABC', tableId: 'tblDEF', viewId: 'viwGHI' }
	);
});

test('extractAirtableIds：无 view 时 viewId 为空', () => {
	assert.deepEqual(
		makeFetcher().extractAirtableIds('https://airtable.com/appABC/tblDEF'),
		{ baseId: 'appABC', tableId: 'tblDEF', viewId: '' }
	);
});

test('extractAirtableIds：http + query 把 ?view= 吃进 tableId（现状特征化）', () => {
	assert.deepEqual(
		makeFetcher().extractAirtableIds('http://airtable.com/appABC/tblDEF?view=viwGHI'),
		{ baseId: 'appABC', tableId: 'tblDEF?view=viwGHI', viewId: '' }
	);
});

test('extractAirtableIds：非 airtable 域名三项全空', () => {
	assert.deepEqual(
		makeFetcher().extractAirtableIds('https://example.com/appABC/tblDEF'),
		{ baseId: '', tableId: '', viewId: '' }
	);
});

test('extractAirtableIds：空串三项全空', () => {
	assert.deepEqual(
		makeFetcher().extractAirtableIds(''),
		{ baseId: '', tableId: '', viewId: '' }
	);
});

test('makeApiUrl 拼出 base/table?view= 形式', () => {
	assert.equal(
		makeFetcher().makeApiUrl({ baseId: 'appABC', tableId: 'tblDEF', viewId: 'viwGHI' }),
		'https://api.airtable.com/v0/appABC/tblDEF?view=viwGHI'
	);
});

test('convertToValidFileName 将非法字符替换为连字符并 trim', () => {
	assert.equal(
		makeFetcher().convertToValidFileName('  a/b\\c:d\'e"f()（）{}<>.*  '),
		'a-b-c-d-e-f----------'
	);
});

test('fetchData 选 1 天：四个 fields 与 <= 1 公式，header 为 Bearer SECRET', async () => {
	const { calls, restore } = stubFetch([{ records: [], offset: '' }]);
	try {
		await makeFetcher().fetchData();
		assert.equal(calls.length, 1);
		for (const field of [DEFAULT_FIELD_NAMES.title, DEFAULT_FIELD_NAMES.content,
			DEFAULT_FIELD_NAMES.subFolder, DEFAULT_FIELD_NAMES.updatedIn]) {
			assert.ok(calls[0].url.includes(`fields%5B%5D=${field}`), `缺 fields=${field}`);
		}
		assert.ok(calls[0].url.includes('filterByFormula=%7BUpdatedIn%7D%20%3C%3D%201'));
		assert.equal(calls[0].opts.headers.Authorization, 'Bearer SECRET');
	} finally {
		restore();
	}
});

test('fetchData 选 All notes(9999)：仍生成 <= 9999（现状特征化）', async () => {
	const originalOpen = FuzzySuggestModal.prototype.open;
	FuzzySuggestModal.prototype.open = function () {
		const items = this.getItems();
		this.onChooseItem(items[5], {});
	};
	const { calls, restore } = stubFetch([{ records: [], offset: '' }]);
	try {
		await makeFetcher().fetchData();
		assert.ok(calls[0].url.includes('filterByFormula=%7BUpdatedIn%7D%20%3C%3D%209999'));
	} finally {
		restore();
		FuzzySuggestModal.prototype.open = originalOpen;
	}
});

test('getAllRecordsFromTable 合并两页记录，第二页 URL 带 offset=NEXT', async () => {
	const { calls, restore } = stubFetch([
		{ records: [{ fields: { Title: 'A' } }], offset: 'NEXT' },
		{ records: [{ fields: { Title: 'B' } }], offset: '' },
	]);
	try {
		const records = await makeFetcher().fetchData();
		assert.equal(records.length, 2);
		assert.equal(calls.length, 2);
		assert.ok(calls[1].url.includes('offset=NEXT'));
	} finally {
		restore();
	}
});

test('fetchData：日期选择被取消（Esc）时返回 null 且不发起请求', async () => {
	const originalOpen = FuzzySuggestModal.prototype.open;
	FuzzySuggestModal.prototype.open = function () {
		this.onClose();
	};
	const { calls, restore } = stubFetch([{ records: [], offset: '' }]);
	try {
		const result = await makeFetcher().fetchData();
		assert.equal(result, null);
		assert.equal(calls.length, 0);
	} finally {
		restore();
		FuzzySuggestModal.prototype.open = originalOpen;
	}
});

test('fetchData：真实顺序（先 onClose 再 onChooseItem）不误判为取消', async () => {
	const originalOpen = FuzzySuggestModal.prototype.open;
	FuzzySuggestModal.prototype.open = function () {
		const items = this.getItems();
		this.onClose();                    // 真实 Obsidian：先 close() → onClose
		this.onChooseItem(items[0], {});   // 再 onChooseSuggestion → onChooseItem
	};
	const { calls, restore } = stubFetch([{ records: [], offset: '' }]);
	try {
		const result = await makeFetcher().fetchData();
		assert.ok(Array.isArray(result), '真实顺序下选中应返回记录数组，而非 null');
		assert.equal(result.length, 0);
		assert.equal(calls.length, 1);
	} finally {
		restore();
		FuzzySuggestModal.prototype.open = originalOpen;
	}
});

test('fetchData 在 suggester.open() 之后调用一次 onDatePromptOpen', async () => {
	const source = {
		name: 'Demo',
		url: 'https://airtable.com/appABC/tblDEF/viwGHI',
		apiKey: 'SECRET',
		path: 'Notes',
		willExport: true,
	};
	const originalOpen = FuzzySuggestModal.prototype.open;
	let opened = false;
	FuzzySuggestModal.prototype.open = function () {
		opened = true;
		const items = this.getItems();
		if (items.length) this.onChooseItem(items[0], {});
	};
	let calls = 0;
	let openedWhenCalled = null;
	const { restore } = stubFetch([{ records: [], offset: '' }]);
	try {
		const fetcher = new AirtableFetcher(source, { vault: {} }, () => {
			calls += 1;
			openedWhenCalled = opened;
		});
		await fetcher.fetchData();
		assert.equal(calls, 1);
		assert.equal(openedWhenCalled, true);
	} finally {
		restore();
		FuzzySuggestModal.prototype.open = originalOpen;
	}
});
