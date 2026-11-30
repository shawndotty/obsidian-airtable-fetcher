/**
 * `src/utils.ts` 的纯函数用例 —— base64 编解码。
 * 编码走 `btoa(encodeURIComponent(str))`，解码走 `decodeURIComponent(atob(str))`，
 * 因此非 ASCII 字符往返依赖 URI 编码这一步；非法输入靠 catch 回退原串。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { encodeBase64, decodeBase64 } = await jiti.import('../src/utils.ts');

test('空串编码与解码都返回空串', () => {
	assert.equal(encodeBase64(''), '');
	assert.equal(decodeBase64(''), '');
});

test('中文与 emoji 往返还原', () => {
	for (const input of ['测试', '你好 😀', 'mixed 中 English']) {
		assert.equal(decodeBase64(encodeBase64(input)), input);
	}
});

test('编码结果是 URI 编码后 btoa', () => {
	assert.equal(encodeBase64('测试'), 'JUU2JUI1JThCJUU4JUFGJTk1');
});

test('非法 base64 解码回退原串', () => {
	const input = '!!!not-base64!!!';
	assert.equal(decodeBase64(input), input);
});
