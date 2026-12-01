/**
 * 新版 IOTO Fetch 附件下载链路用例（Research §6 九类）。
 * jiti 直导 TS 源码，无需构建；只替 Obsidian 边界，不模拟真实 UI。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { notices, Vault } = await jiti.import('obsidian');
const sync = await jiti.import('../src/attachment-sync.ts');
const fieldTools = await jiti.import('../src/attachment-fields.ts');
const { AirtableFetcher } = await jiti.import('../src/airtable-fetcher.ts');
const ObAirtableFetcher = (await jiti.import('../src/main.ts')).default;
const { encodeBase64, decodeBase64 } = await jiti.import('../src/utils.ts');

function makeSource(overrides = {}) {
	return {
		name: 'Demo',
		url: 'https://airtable.com/appABC/tblDEF/viwGHI',
		apiKey: 'SECRET',
		path: 'Notes',
		willExport: true,
		...overrides,
	};
}

function configOf(source) {
	return fieldTools.resolveAttachmentConfig(source);
}

function okJson(data) {
	return { ok: true, json: async () => data };
}

function okBytes(bytes) {
	const copy = new Uint8Array(bytes.length);
	copy.set(bytes);
	return { ok: true, arrayBuffer: async () => copy.buffer };
}

function failed(status = 403) {
	return { ok: false, status };
}

function stubFetch(handler) {
	const calls = [];
	const original = global.fetch;
	global.fetch = async (url, opts) => {
		calls.push({ url, opts });
		return handler(url, opts);
	};
	return { calls, restore: () => { global.fetch = original; } };
}

function makeSyncer(vault, source = makeSource(), events = null) {
	return new sync.AttachmentSyncer(vault, {
		apiKey: source.apiKey,
		apiUrlRoot: 'https://api.airtable.com/v0/',
		baseId: 'appABC',
		tableId: 'tblDEF',
		onEvent: events ? (event) => events.push(event) : undefined,
	});
}

function clearNotices() {
	notices.length = 0;
}

// ── 1. 纯算法 ────────────────────────────────────────────────
test('splitBaseAndExt / parsePartFileName / makePartFileName 往返一致', () => {
	assert.deepEqual(sync.splitBaseAndExt('pic.part01-05.png'), ['pic.part01-05', 'png']);
	assert.deepEqual(sync.splitBaseAndExt('noext'), ['noext', '']);
	const info = sync.parsePartFileName('pic.part03-05.png');
	assert.deepEqual(info, {
		base: 'pic', ext: 'png', index: 3, total: 5, name: 'pic.png',
	});
	assert.equal(sync.parsePartFileName('pic.png'), null);
	assert.equal(sync.parsePartFileName('pic.part06-05.png'), null);
	assert.equal(sync.makePartFileName('pic.png', 3, 5), 'pic.part03-05.png');
});

test('concatBytes 乱序拼接 + shortHash 稳定且区分字节', () => {
	const merged = sync.concatBytes([
		new Uint8Array([3]), new Uint8Array([1]), new Uint8Array([2]),
	]);
	assert.deepEqual(Array.from(merged), [3, 1, 2]);
	const hash = sync.shortHash(new Uint8Array([1, 2, 3]));
	assert.match(hash, /^[0-9a-f]{8}$/);
	assert.equal(hash, sync.shortHash(new Uint8Array([1, 2, 3])));
	assert.notEqual(hash, sync.shortHash(new Uint8Array([1, 2, 4])));
});

test('默认 9 项列名 + 默认关，Folder / UpdatedTime 已删除', () => {
	const names = fieldTools.DEFAULT_FIELD_NAMES;
	assert.equal(names.title, 'Title');
	assert.equal(names.content, 'MD');
	assert.equal(names.subFolder, 'SubFolder');
	assert.equal(names.extension, 'Extension');
	assert.equal(names.attachment, 'Attachment');
	assert.equal(names.chunks, 'AttachmentChunks');
	assert.equal(names.size, 'AttachmentSize');
	assert.equal(names.hash, 'AttachmentHash');
	assert.equal(names.updatedIn, 'UpdatedIn');
	assert.equal('folder' in names, false);
	assert.equal('updatedTime' in names, false);
	// 缺省源 = 默认值
	const fallback = configOf(makeSource());
	assert.deepEqual(fallback.fieldNames, names);
	assert.notEqual(fallback.fieldNames, names); // 非共享引用
	assert.equal(configOf(null).enabled, false);
	assert.equal('attachmentField' in configOf(null), false);
});

test('逐项覆盖生效，缺省项回退默认', () => {
	const cfg = configOf(makeSource({
		fieldNames: {
			title: '标题', content: '正文', subFolder: '子目录', extension: '类型',
			attachment: '附件', chunks: '分片', size: '字节', hash: '哈希', updatedIn: '更新于',
		},
	}));
	assert.deepEqual(cfg.fieldNames, {
		title: '标题', content: '正文', subFolder: '子目录', extension: '类型',
		attachment: '附件', chunks: '分片', size: '字节', hash: '哈希', updatedIn: '更新于',
	});
	const partial = configOf(makeSource({ fieldNames: { title: '标题' } }));
	assert.equal(partial.fieldNames.title, '标题');
	assert.equal(partial.fieldNames.content, 'MD');
});

// ── 2-3. 取数列 ───────────────────────────────────────────────
test('未开附件时取数 URL 与现状四列逐字一致', async () => {
	const { calls, restore } = stubFetch(() => okJson({ records: [], offset: '' }));
	try {
		await new AirtableFetcher(makeSource(), { vault: {} }).fetchData();
		const url = decodeURIComponent(calls[0].url);
		for (const field of ['Title', 'MD', 'SubFolder', 'UpdatedIn']) {
			assert.ok(url.includes(`fields[]=${field}`), `缺字段 ${field}`);
		}
		assert.ok(url.includes('filterByFormula={UpdatedIn} <= 1'));
	} finally {
		restore();
	}
});

test('开启附件时取数 URL 含固定英文列，且不带日期公式', async () => {
	const source = makeSource({ attachmentSync: { enabled: true } });
	const { calls, restore } = stubFetch(() => okJson({ records: [], offset: '' }));
	try {
		await new AirtableFetcher(source, { vault: {} }).fetchData();
		const url = decodeURIComponent(calls[0].url);
		for (const field of [
			'Title', 'MD', 'SubFolder', 'Extension',
			'Attachment', 'AttachmentChunks', 'AttachmentSize', 'AttachmentHash',
		]) {
			assert.ok(url.includes(`fields[]=${field}`), `缺字段 ${field}`);
		}
		assert.ok(!url.includes('UpdatedIn'));
		assert.ok(!url.includes('filterByFormula'));
	} finally {
		restore();
	}
});

test('附件源不生成日期公式', async () => {
	const source = makeSource({ attachmentSync: { enabled: true } });
	const { calls, restore } = stubFetch(() => okJson({ records: [], offset: '' }));
	try {
		await new AirtableFetcher(source, { vault: {} }).fetchData();
		assert.ok(!decodeURIComponent(calls[0].url).includes('filterByFormula'));
	} finally {
		restore();
	}
});

// ── 4. 列预检 ─────────────────────────────────────────────────
function metaTables(fields) {
	return okJson({ tables: [{ id: 'tblDEF', fields: fields.map((name) => ({ name })) }] });
}

test('列预检：缺必需列时只发一次 meta 并跳过整源', async () => {
	clearNotices();
	const source = makeSource({ id: 'src1', attachmentSync: { enabled: true } });
	const columns = ['Title', 'SubFolder', 'Extension', 'Attachment'];
	const { calls, restore } = stubFetch((url) => {
		if (url.includes('/meta/')) return metaTables(columns);
		return okJson({ records: [], offset: '' });
	});
	try {
		const fetcher = new AirtableFetcher(source, { vault: {} });
		const ok = await fetcher.precheckColumns(configOf(source));
		assert.equal(ok, false);
		await fetcher.precheckColumns(configOf(source));
		assert.equal(calls.length, 1);
		assert.ok(calls[0].url.includes('/meta/bases/appABC/tables'));
		assert.equal(calls[0].opts.headers.Authorization, 'Bearer SECRET');
		assert.ok(notices.some((m) => m.includes('缺少必需列') || m.includes('Required columns missing')));
	} finally {
		restore();
	}
});

test('列预检：scope 失败返回 null 语义（true=跳过预检）', async () => {
	const source = makeSource({ id: 'src1', attachmentSync: { enabled: true } });
	const { calls, restore } = stubFetch(() => failed(403));
	try {
		const fetcher = new AirtableFetcher(source, { vault: {} });
		assert.equal(await fetcher.precheckColumns(configOf(source)), true);
		assert.equal(calls.length, 1);
	} finally {
		restore();
	}
});

test('列预检缓存按源 id：不同源各发一次 meta，不串味', async () => {
	const columns = ['Title', 'Attachment', 'AttachmentChunks', 'AttachmentSize', 'AttachmentHash'];
	const { calls, restore } = stubFetch(() => metaTables(columns));
	try {
		const a = makeSource({ id: 'src-a', apiKey: 'KEY_A', attachmentSync: { enabled: true } });
		const b = makeSource({ id: 'src-b', apiKey: 'KEY_B', attachmentSync: { enabled: true } });
		await new AirtableFetcher(a, { vault: {} }).precheckColumns(configOf(a));
		await new AirtableFetcher(b, { vault: {} }).precheckColumns(configOf(b));
		assert.equal(calls.length, 2);
		assert.equal(calls[0].opts.headers.Authorization, 'Bearer KEY_A');
		assert.equal(calls[1].opts.headers.Authorization, 'Bearer KEY_B');
	} finally {
		restore();
	}
});

// ── 5. 命中分流 / record.id 透传 ─────────────────────────────
test('附件记录命中分流：不写 .md，record.id 透传到刷新链路', async () => {
	clearNotices();
	const bytes = new Uint8Array([1, 2, 3]);
	const source = makeSource({
		id: 'src1',
		path: 'Notes',
		attachmentSync: { enabled: true },
	});
	const recordFields = {
		Title: 'pic',
		SubFolder: 'Sub',
		Extension: 'png',
		Attachment: [{ id: 'a1', filename: 'pic.part01-01.png', url: 'https://signed/part1' }],
		AttachmentChunks: 1,
		AttachmentSize: 3,
		AttachmentHash: sync.shortHash(bytes),
	};
	const { calls, restore } = stubFetch((url) => {
		if (url.includes('/meta/')) {
			return metaTables([
				'Title', 'SubFolder', 'Extension', 'Attachment',
				'AttachmentChunks', 'AttachmentSize', 'AttachmentHash',
			]);
		}
		if (url.includes('api.airtable.com/v0/appABC/tblDEF/rec1')) {
			return okJson({ fields: { Attachment: [{ id: 'a1', url: 'https://fresh/part1' }] } });
		}
		if (url === 'https://signed/part1') return failed(403);
		if (url === 'https://fresh/part1') return okBytes(bytes);
		if (url.includes('fields%5B%5D')) {
			return okJson({ records: [{ id: 'rec1', fields: recordFields }], offset: '' });
		}
		return okJson({ records: [], offset: '' });
	});
	const vault = new Vault();
	try {
		await new AirtableFetcher(source, { vault }).createOrUpdateNotesInOBFromSourceTable(source);
		assert.ok(calls.some((c) => c.url.includes('/appABC/tblDEF/rec1')), 'record.id 未透传');
		assert.equal(vault.writes.length, 1);
		assert.equal(vault.writes[0].path, 'Notes/Sub/pic.png');
		assert.ok(vault.writes[0].data instanceof ArrayBuffer);
		assert.deepEqual(Array.from(new Uint8Array(vault.writes[0].data)), [1, 2, 3]);
		assert.ok(!Array.from(vault.files.keys()).some((p) => p.endsWith('.md')));
	} finally {
		restore();
	}
});

test('subFolder 含 .. / 绝对路径 / 盘符时被拒且提示，落回目标根', async () => {
	clearNotices();
	const bytes = new Uint8Array([1]);
	const source = makeSource({ id: 'src-unsafe', path: 'Notes', attachmentSync: { enabled: true } });
	for (const unsafe of ['../../etc', '/abs/path', 'C:\\evil']) {
		const recordFields = {
			Title: 'pic', SubFolder: unsafe, Extension: 'png',
			Attachment: [{ id: 'a1', filename: 'pic.png', url: 'https://signed/part1' }],
			AttachmentChunks: 1, AttachmentSize: 1, AttachmentHash: sync.shortHash(bytes),
		};
		const { restore } = stubFetch((url) => {
			if (url.includes('/meta/')) {
				return metaTables(['Title', 'SubFolder', 'Extension', 'Attachment',
					'AttachmentChunks', 'AttachmentSize', 'AttachmentHash']);
			}
			if (url === 'https://signed/part1') return okBytes(bytes);
			if (url.includes('fields%5B%5D')) return okJson({ records: [{ id: 'r1', fields: recordFields }], offset: '' });
			return okJson({});
		});
		const vault = new Vault();
		try {
			await new AirtableFetcher(source, { vault }).createOrUpdateNotesInOBFromSourceTable(source);
			assert.equal(vault.writes.length, 1);
			assert.equal(vault.writes[0].path, 'Notes/pic.png'); // 未拼非法子目录
			assert.ok(notices.some((m) => m.includes('不安全路径') || m.includes('Unsafe path')));
		} finally {
			restore();
		}
	}
});

// ── 6. 合并与双校验 ───────────────────────────────────────────
test('乱序五片拼成 [1,2,3,4,5] 并落盘', async () => {
	const expected = new Uint8Array([1, 2, 3, 4, 5]);
	const source = makeSource({ attachmentSync: { enabled: true } });
	const config = configOf(source);
	const attachments = [3, 1, 5, 2, 4].map((i) => ({
		id: `p${i}`,
		filename: `pic.part0${i}-05.png`,
		url: `https://signed/p${i}`,
	}));
	const recordFields = {
		Attachment: attachments,
		AttachmentChunks: 5,
		AttachmentSize: 5,
		AttachmentHash: sync.shortHash(expected),
	};
	const { restore } = stubFetch((url) => {
		const m = /\/p(\d)$/.exec(url);
		return m ? okBytes(new Uint8Array([Number(m[1])])) : okJson({});
	});
	const vault = new Vault();
	try {
		const outcome = await makeSyncer(vault).restoreAttachmentFromRecord(
			'rec1', recordFields, 'pic', 'png', 'Notes', config
		);
		assert.equal(outcome.restored, 1);
		assert.equal(vault.writes.length, 1);
		assert.deepEqual(Array.from(new Uint8Array(vault.writes[0].data)), [1, 2, 3, 4, 5]);
	} finally {
		restore();
	}
});

test('size 不符零写入，hash 不符零写入', async () => {
	const source = makeSource({ attachmentSync: { enabled: true } });
	const config = configOf(source);
	const attachment = [{ id: 'p1', filename: 'pic.part01-01.png', url: 'https://signed/p1' }];
	const events = [];
	const { restore } = stubFetch(() => okBytes(new Uint8Array([1, 2, 3])));
	try {
		for (const meta of [
			{ AttachmentChunks: 1, AttachmentSize: 99, AttachmentHash: '' },
			{ AttachmentChunks: 1, AttachmentSize: 3, AttachmentHash: 'deadbeef' },
		]) {
			const vault = new Vault();
			const outcome = await makeSyncer(vault, source, events).restoreAttachmentFromRecord(
				'rec1',
				{ Attachment: attachment, ...meta },
				'pic', 'png', 'Notes', config
			);
			assert.equal(outcome.failed, 1);
			assert.equal(vault.writes.length, 0);
		}
		assert.ok(events.some((event) => event.type === 'item-error'
			&& (event.text.includes('size or hash mismatch') || event.text.includes('大小或哈希不符'))));
	} finally {
		restore();
	}
});

test('缺片只落已有分片，绝不拼完整文件', async () => {
	const source = makeSource({ attachmentSync: { enabled: true } });
	const config = configOf(source);
	const attachments = [
		{ id: 'p1', filename: 'pic.part01-03.png', url: 'https://signed/p1' },
		{ id: 'p2', filename: 'pic.part02-03.png', url: 'https://signed/p2' },
	];
	const { restore } = stubFetch((url) => {
		const m = /\/p(\d)$/.exec(url);
		return m ? okBytes(new Uint8Array([Number(m[1])])) : okJson({});
	});
	const vault = new Vault();
	try {
		const outcome = await makeSyncer(vault).restoreAttachmentFromRecord(
			'rec1',
			{ Attachment: attachments, AttachmentChunks: 3, AttachmentSize: 3, AttachmentHash: '' },
			'pic', 'png', 'Notes', config
		);
		assert.equal(outcome.raw, 2);
		assert.equal(outcome.restored, 0);
		assert.deepEqual(vault.writes.map((w) => w.path).sort(), [
			'Notes/pic.part01-03.png', 'Notes/pic.part02-03.png',
		]);
	} finally {
		restore();
	}
});

// ── 7. 签名 URL 刷新与配置目录二进制 ─────────────────────────
test('签名 URL 403 后按 /{recordId} 刷新再取', async () => {
	const syncer = makeSyncer(new Vault());
	const config = configOf(makeSource({ attachmentSync: { enabled: true } }));
	const { calls, restore } = stubFetch((url) => {
		if (url === 'https://signed/old') return failed(403);
		if (url === 'https://api.airtable.com/v0/appABC/tblDEF/rec9') {
			return okJson({ fields: { Attachment: [{ id: 'a1', url: 'https://signed/new' }] } });
		}
		if (url === 'https://signed/new') return okBytes(new Uint8Array([7, 8]));
		return okJson({});
	});
	try {
		const bytes = await syncer.fetchAttachmentBytes(
			{ id: 'a1', url: 'https://signed/old' }, 'rec9', config
		);
		assert.deepEqual(Array.from(bytes || []), [7, 8]);
		assert.ok(calls.some((c) => c.url.endsWith('/appABC/tblDEF/rec9')));
	} finally {
		restore();
	}
});

test('.obsidian/... 路径走 adapter.writeBinary 而非文本 write', async () => {
	const vault = new Vault();
	const syncer = makeSyncer(vault);
	await syncer.writeAttachmentFileIfChanged(
		'.obsidian/plugins/obsidian-airtable-fetcher/pic.png',
		new Uint8Array([4, 5, 6])
	);
	assert.equal(vault.writes.length, 1);
	assert.equal(vault.writes[0].binary, true);
	assert.ok(vault.writes[0].data instanceof ArrayBuffer);
});

// ── 8. 配置往返 ───────────────────────────────────────────────
test('loadSettings 为旧源补默认关；saveSettings 深拷贝保留 attachmentSync', async () => {
	const app = { commands: { removeCommand() {} } };
	const plugin = new ObAirtableFetcher(app, { id: 'obsidian-airtable-fetcher' });
	const legacy = {
		id: 'src1', name: 'Demo', url: '', apiKey: encodeBase64('SECRET'),
		path: '', willExport: true,
	};
	plugin.loadData = async () => ({ fetchSources: [legacy] });
	await plugin.loadSettings();
	assert.deepEqual(plugin.settings.fetchSources[0].attachmentSync, { enabled: false });

	plugin.settings.fetchSources[0].attachmentSync = {
		enabled: true,
		skipDownload: true,
	};
	await plugin.saveSettings();
	assert.deepEqual(plugin.savedData.fetchSources[0].attachmentSync, {
		enabled: true,
		skipDownload: true,
	});
	assert.equal(plugin.settings.fetchSources[0].apiKey, 'SECRET');
	assert.equal(decodeBase64(plugin.savedData.fetchSources[0].apiKey), 'SECRET');
});

test('设置页导出/复制的对象展开语义保留新字段（往返不丢）', () => {
	const source = {
		id: 'src1', name: 'Demo', apiKey: 'SECRET', path: '', willExport: true,
		attachmentSync: { enabled: true, skipDownload: true },
	};
	const copy = { ...source };
	delete copy.id;
	copy.apiKey = encodeBase64(copy.apiKey);
	const restored = JSON.parse(JSON.stringify([copy]))[0];
	restored.apiKey = decodeBase64(restored.apiKey);
	assert.deepEqual(restored.attachmentSync, source.attachmentSync);
	assert.equal(restored.id, undefined);
});

// ── 9. 分页护栏 ───────────────────────────────────────────────
test('连续 fetch 失败 3 次后退出，不死循环', async () => {
	clearNotices();
	const { calls, restore } = stubFetch(() => { throw new Error('network down'); });
	try {
		const records = await new AirtableFetcher(makeSource(), { vault: {} })
			.getAllRecordsFromTable('https://api.airtable.com/v0/x');
		assert.deepEqual(records, []);
		assert.equal(calls.length, 3);
		assert.ok(notices.some((m) => m.includes('Fetch failed repeatedly') || m.includes('连续获取失败')));
	} finally {
		restore();
	}
});
