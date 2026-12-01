// obsidian 依赖只提供 .d.ts（package.json 的 "main" 是空串），没有运行时代码。
// 这里给出单测所需的最小可导入实现，**只替 Obsidian 边界，不模拟 Obsidian 行为**：
// 桩里的函数一律不做真实渲染 / 布局 / 事件，测试断言的都是插件自己的纯逻辑。
//
// 必须放在插件目录内（不能放仓库外的共享目录）：`moment` 是从这里重导出的，
// 模块解析基准在插件目录时才能命中 node_modules/moment。

// 重导出**真实** moment：`lang/helpers.ts` 读 moment.locale() 选词典，
// 用假 moment 会掩盖 zh-cn / zh-tw 这类真实语言变体的行为。
import moment from 'moment';

export { moment };

/** 空壳类：源码只 import 后赋值/继承，测试不触发真实 Obsidian 行为。 */
export class App {}

/**
 * 最小内存 Vault 桩：供附件下载链路用例断言落盘。
 * 只补本插件用到的能力，不模拟 Obsidian 真实渲染/事件。
 */
export class Vault {
	constructor() {
		this.files = new Map();
		this.folders = new Set();
		this.writes = [];
		this.adapter = {
			exists: async (path) => this.files.has(path) || this.folders.has(path),
			writeBinary: async (path, data) => {
				this.writes.push({ path, data, binary: true });
				this.files.set(path, data);
			},
			write: async (path, data) => {
				this.writes.push({ path, data, binary: false });
				this.files.set(path, data);
			},
		};
	}

	async create(path, content) {
		this.files.set(path, content);
		return { path };
	}

	async createFolder(path) {
		this.folders.add(path);
	}

	async modify(file, content) {
		this.files.set(file.path, content);
	}

	async modifyBinary(file, data) {
		this.writes.push({ path: file.path, data, binary: true });
		this.files.set(file.path, data);
	}

	getFileByPath(path) {
		return this.files.has(path) ? { path } : null;
	}

	getAbstractFileByPath(path) {
		return this.files.has(path) ? { path } : null;
	}
}
export class PluginSettingTab {}
export class Setting {}
export class Modal {}
export class FuzzyMatch {}

export function setIcon() {}
export function normalizePath(path) {
	return String(path).replace(/^\/+|\/+$/g, '');
}

/** commands.ts / main.ts 用它注销旧命令；记录调用，便于断言注销顺序。 */
export const removedCommands = [];

/**
 * 默认 `open()` 同步触发 `onChooseItem` 第一项，驱动 `fetchData()` 走完 Promise。
 * 测试可覆写实例 `open()` 以选不同筛选项。
 */
export class FuzzySuggestModal {
	constructor(app) {
		this.app = app;
	}

	open() {
		const items = this.getItems();
		if (items.length) this.onChooseItem(items[0], {});
	}

	getItems() {
		return [];
	}

	onChooseItem() {}
}

/**
 * 命令层是 `void` 函数，提示文案是它唯一的可观测输出，用例靠这个数组断言文案与「有没有提示」。
 */
export const notices = [];

export class Notice {
	constructor(message) {
		this.message = message;
		this.hidden = false;
		notices.push(message);
	}

	hide() {
		this.hidden = true;
	}
}

/**
 * main.ts 的插件基类壳：构造收 app / manifest，loadData / saveData / addCommand /
 * addSettingTab 都做最小记录，让 loadSettings / saveSettings / onload / refreshCommands 可测。
 */
export class Plugin {
	constructor(app, manifest) {
		this.app = app;
		this.manifest = manifest;
		this.commands = [];
		this.settingTabs = [];
		this.savedData = null;
	}

	async loadData() {
		return null;
	}

	async saveData(data) {
		this.savedData = data;
	}

	addCommand(command) {
		this.commands.push(command);
		return command;
	}

	addSettingTab(tab) {
		this.settingTabs.push(tab);
	}
}
