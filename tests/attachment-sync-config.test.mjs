/**
 * 附件配置的固定英文列名口径与不可变 setter（Plan §0.0 / P0.2）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const fields = await jiti.import('../src/attachment-fields.ts');
const { AirtableFetcher } = await jiti.import('../src/airtable-fetcher.ts');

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

test('已有 attachmentSync 经两个 setter 后其它子字段不丢', () => {
	const source = makeSource({
		attachmentSync: { enabled: true, skipDownload: true, extensions: ['png'] },
	});
	const off = fields.setAttachmentEnabled(source, false);
	assert.deepEqual(off.attachmentSync, {
		enabled: false, skipDownload: true, extensions: ['png'],
	});
	const on = fields.setAttachmentEnabled(source, true);
	assert.deepEqual(on.attachmentSync, {
		enabled: true, skipDownload: true, extensions: ['png'],
	});
	const noSkip = fields.setAttachmentSkipDownload(source, false);
	assert.deepEqual(noSkip.attachmentSync, {
		enabled: true, skipDownload: false, extensions: ['png'],
	});
	// 入参不变（不可变更新）
	assert.deepEqual(source.attachmentSync, {
		enabled: true, skipDownload: true, extensions: ['png'],
	});
	assert.notEqual(off, source);
	assert.notEqual(off.attachmentSync, source.attachmentSync);
});

test('无 attachmentSync 的源初始化后 enabled 正确', () => {
	const source = makeSource();
	const on = fields.setAttachmentEnabled(source, true);
	assert.deepEqual(on.attachmentSync, { enabled: true });
	const skipped = fields.setAttachmentSkipDownload(source, true);
	assert.deepEqual(skipped.attachmentSync, { enabled: false, skipDownload: true });
	assert.equal(source.attachmentSync, undefined);
});

test('resolveAttachmentConfig：enabled === true 才算开，列名恒为固定英文', () => {
	for (const value of [undefined, null, false, 1, 'true', {}]) {
		const cfg = fields.resolveAttachmentConfig(
			makeSource({ attachmentSync: { enabled: value } })
		);
		assert.equal(cfg.enabled, false);
	}
	assert.equal(fields.resolveAttachmentConfig(makeSource({
		attachmentSync: { enabled: true },
	})).enabled, true);
	const cfg = fields.resolveAttachmentConfig(null);
	assert.equal('attachmentField' in cfg, false);
	assert.deepEqual(cfg.fieldNames, fields.ATTACHMENT_FIELD_NAMES);
	assert.deepEqual(cfg.extensions, []);
	assert.equal(cfg.skipDownload, false);
});

test('残留 fieldNames / attachmentField 的老配置被忽略（不迁移、不报错）', async () => {
	const source = makeSource({
		attachmentSync: {
			enabled: true,
			attachmentField: '我的附件',
			fieldNames: { preset: 'IOTO-简中', title: '标题', attachment: '附件' },
		},
	});
	const cfg = fields.resolveAttachmentConfig(source);
	assert.deepEqual(cfg.fieldNames, fields.ATTACHMENT_FIELD_NAMES);

	const calls = [];
	const original = global.fetch;
	global.fetch = async (url) => {
		calls.push(url);
		return { ok: true, json: async () => ({ records: [], offset: '' }) };
	};
	try {
		await new AirtableFetcher(source, { vault: {} }).fetchData(cfg);
		const url = decodeURIComponent(calls[0]);
		for (const field of ['Title', 'Attachment', 'AttachmentChunks', 'AttachmentSize', 'AttachmentHash']) {
			assert.ok(url.includes(`fields[]=${field}`), `缺固定英文列 ${field}`);
		}
		assert.ok(!url.includes('标题') && !url.includes('附件'));
		assert.ok(!url.includes('UpdatedIn'));
	} finally {
		global.fetch = original;
	}
});
