/**
 * 词典 key 对齐用例 —— 防止「英文加了 key、翻译漏了」或「翻译里写了英文没有的 key」。
 * helpers.ts 的 localeMap 只登记 en / zh-cn / zh-tw，这里也断言这三份都在且 key 集合一致。
 */

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false });
const LOCALE_DIR = fileURLToPath(new URL('../src/lang/locale/', import.meta.url));

function discoverLocaleNames() {
	return readdirSync(LOCALE_DIR)
		.filter((name) => name.endsWith('.ts'))
		.map((name) => name.replace(/\.ts$/, ''))
		.filter((name) => name !== 'index')
		.sort();
}

async function loadDictionary(name) {
	const mod = await jiti.import(path.join(LOCALE_DIR, `${name}.ts`));
	return mod.default ?? mod;
}

const names = discoverLocaleNames();

test('发现 en / zh-cn / zh-tw 三份词典', () => {
	assert.deepEqual(names, ['en', 'zh-cn', 'zh-tw']);
});

test('三份词典 key 集合完全一致（各 76 个）', async () => {
	const dicts = {};
	for (const name of names) dicts[name] = await loadDictionary(name);
	const enKeys = Object.keys(dicts.en).sort();
	// 新增/删除词典 key 时同步更新此快照值
	assert.equal(enKeys.length, 76);
	for (const name of names) {
		assert.deepEqual(Object.keys(dicts[name]).sort(), enKeys, `${name} 的 key 集合应与 en 一致`);
	}
});

test('三份词典都没有空值或非字符串值', async () => {
	for (const name of names) {
		const dict = await loadDictionary(name);
		for (const [key, value] of Object.entries(dict)) {
			assert.equal(typeof value, 'string', `${name}/${key} 应为字符串`);
			assert.notEqual(value.trim(), '', `${name}/${key} 不应为空`);
		}
	}
});
