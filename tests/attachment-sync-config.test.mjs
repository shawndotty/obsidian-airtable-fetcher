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

test('resolveAttachmentConfig：enabled === true 才算开，缺省列名 = 默认 9 项', () => {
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
	assert.deepEqual(cfg.fieldNames, fields.DEFAULT_FIELD_NAMES);
	assert.notEqual(cfg.fieldNames, fields.DEFAULT_FIELD_NAMES); // 返回新对象，非共享引用
	assert.deepEqual(cfg.extensions, []);
	assert.equal(cfg.skipDownload, false);
});

test('resolveFieldNames：逐项覆盖生效，未覆盖项留默认，空串留默认', () => {
	const cfg = fields.resolveAttachmentConfig(makeSource({
		fieldNames: { title: '标题', attachment: '附件', content: '  ', size: 42 },
	}));
	assert.equal(cfg.fieldNames.title, '标题');
	assert.equal(cfg.fieldNames.attachment, '附件');
	assert.equal(cfg.fieldNames.content, 'MD'); // 空白串 → 默认
	assert.equal(cfg.fieldNames.size, 'AttachmentSize'); // 非字符串 → 默认
	assert.equal(cfg.fieldNames.subFolder, 'SubFolder');
	assert.equal(cfg.fieldNames.updatedIn, 'UpdatedIn');
});

test('旧残留 preset / attachmentField / folder / updatedTime 被忽略（无 folder 键、不迁移）', async () => {
	const source = makeSource({
		attachmentSync: {
			enabled: true,
			attachmentField: '我的附件',
			fieldNames: { preset: 'IOTO-简中' },
		},
		fieldNames: {
			preset: 'IOTO-简中',
			attachmentField: '我的附件',
			folder: '文件夹',
			updatedTime: '更新时间',
			title: '标题',
			attachment: '附件',
		},
	});
	const cfg = fields.resolveAttachmentConfig(source);
	assert.deepEqual(cfg.fieldNames, {
		...fields.DEFAULT_FIELD_NAMES,
		title: '标题',
		attachment: '附件',
	});
	assert.equal('folder' in cfg.fieldNames, false);
	assert.equal('updatedTime' in cfg.fieldNames, false);
	assert.equal('preset' in cfg.fieldNames, false);
	assert.equal('attachmentField' in cfg.fieldNames, false);

	const calls = [];
	const original = global.fetch;
	global.fetch = async (url) => {
		calls.push(url);
		return { ok: true, json: async () => ({ records: [], offset: '' }) };
	};
	try {
		await new AirtableFetcher(source, { vault: {} }).fetchData(cfg);
		const url = decodeURIComponent(calls[0]);
		for (const field of ['标题', '附件', 'AttachmentChunks', 'AttachmentSize', 'AttachmentHash']) {
			assert.ok(url.includes(`fields[]=${field}`), `缺列 ${field}`);
		}
		assert.ok(!url.includes('文件夹') && !url.includes('更新时间'));
		assert.ok(!url.includes('UpdatedIn')); // 附件源不带日期列
	} finally {
		global.fetch = original;
	}
});

test('setFieldName 不可变：空串删键回退默认，非空写入且入参不变', () => {
	const source = makeSource();
	const renamed = fields.setFieldName(source, 'title', '  标题  ');
	assert.equal(renamed.fieldNames.title, '标题');
	assert.equal(source.fieldNames, undefined);
	assert.notEqual(renamed, source);
	const cleared = fields.setFieldName(renamed, 'title', '   ');
	assert.equal('title' in cleared.fieldNames, false);
	assert.equal(fields.resolveFieldNames(cleared).title, 'Title');
	assert.equal(renamed.fieldNames.title, '标题'); // 上一步入参未变
});
