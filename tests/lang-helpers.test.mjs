/**
 * `src/lang/helpers.ts` 的行为用例 —— `t()` 的语言选择与回退、占位符替换。
 *
 * `helpers.ts` 在**模块加载时**读 `moment.locale()` 决定词典，所以要测不同语言必须
 * 先切 locale 再重新 `jiti.import`（moduleCache:false 保证重新执行模块）。
 * 桩重导出的是真实 moment，`zh-cn` / `zh-tw` 走真实语言路径。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { moment } = await jiti.import('obsidian');

async function tIn(locale, key, variables) {
	moment.locale(locale);
	const { t } = await jiti.import('../src/lang/helpers.ts');
	const value = t(key, variables);
	moment.locale('en');
	return value;
}

test('默认 en 与不支持的语言都回退英文', async () => {
	assert.equal(await tIn('en', 'Untitled'), 'Untitled');
	assert.equal(await tIn('ja', 'Untitled'), 'Untitled');
});

test('{{count}} 占位符按变量替换', async () => {
	const key = 'There are {{count}} files needed to be updated or created.';
	assert.equal(await tIn('en', key, { count: '5' }), 'There are 5 files needed to be updated or created.');
});

test('简繁两种中文拿到不同文案', async () => {
	assert.equal(await tIn('zh-cn', 'Fetch {{name}}'), '获取 {{name}}');
	assert.equal(await tIn('zh-tw', 'Fetch {{name}}'), '獲取 {{name}}');
});

test('无变量时占位符原样返回', async () => {
	assert.equal(await tIn('en', 'Fetch {{name}}'), 'Fetch {{name}}');
});
