/**
 * 附件下载/还原通道（从新版 IOTO Sources 平移，运行时依赖换成插件原生 API）。
 *
 * 同源蓝本：`ioto-update/src/services/db-syncer/attachment-sync.ts`（388 行），
 * 能力来源锚点：
 * - parsePartFileName / makePartFileName：IOTOAirtableSyncer.js:50-67
 * - downloadAttachmentForRecord：IOTOAirtableSyncer.js:691-761
 * - fetchAttachmentBytes：IOTOAirtableSyncer.js:767-801
 * - concatBytes：IOTONoCodeDBSyncer.js:461-471
 * - restoreAttachmentFromRecord：IOTONoCodeDBSyncer.js:331-458
 * - writeAttachmentFileIfChanged：IOTONoCodeDBSyncer.js:474-484
 * - shortHash：IOTOObNoteMaker.js:65-76
 *
 * 纪律：全链路只用原生 fetch（arrayBuffer 是方法），绝不混用 requestUrl 的「属性形状」；
 * 缺片不拼、校验不符不写，绝不落半成品。与蓝本的差异：配置来自逐 fetchSource 的
 * ResolvedAttachmentConfig，makeRecordApiUrl 用本插件的 baseId/tableId 口径。
 */
import { t } from "./lang/helpers";
import type {
	FetchProgressEvent,
	RecordFields,
	ResolvedAttachmentConfig,
} from "./types";

const PART_SUFFIX_PATTERN = /\.(?:part(\d+)-(\d+))\.([^.]+)$/i;

/** 附件元信息（Airtable attachment cell 的一项）。 */
export interface AttachmentLike {
	id?: string;
	url?: string;
	filename?: string;
}

/** 只取插件 Vault 中本通道会用到的能力，避免重定义整个 Obsidian Vault。 */
export interface AttachmentVault {
	adapter?: {
		writeBinary?: (path: string, data: ArrayBuffer) => Promise<void>;
		write?: (path: string, data: unknown) => Promise<void>;
	};
	getAbstractFileByPath?: (path: string) => unknown;
	getFileByPath?: (path: string) => unknown;
	create: (path: string, content: string) => Promise<unknown>;
	modifyBinary: (file: unknown, data: ArrayBuffer) => Promise<void>;
}

export interface PartFileNameInfo {
	base: string;
	ext: string;
	index: number;
	total: number;
	name: string;
}

export function splitBaseAndExt(fileName: string): [string, string] {
	const name = String(fileName ?? "");
	const dot = name.lastIndexOf(".");
	return dot > 0
		? [name.slice(0, dot), name.slice(dot + 1)]
		: [name, ""];
}

/** 反推分片名 → { base, ext, index, total, name }；不是分片名返回 null。 */
export function parsePartFileName(fileName: string): PartFileNameInfo | null {
	const matched = PART_SUFFIX_PATTERN.exec(String(fileName ?? ""));
	if (!matched) return null;
	const index = Number(matched[1]);
	const total = Number(matched[2]);
	const ext = matched[3];
	if (!(index >= 1 && total >= 1 && index <= total)) return null;
	const base = String(fileName).slice(0, matched.index);
	return { base, ext, index, total, name: ext ? `${base}.${ext}` : base };
}

/** 两位补零（不依赖 ES2017 的 padStart，插件 tsconfig lib 只到 ES7）。 */
function pad2(value: number): string {
	const str = String(value);
	return str.length < 2 ? "0" + str : str;
}

/** 生成分片名：index/total 从 1 起，补齐两位便于字典序 = 数值序。 */
export function makePartFileName(
	fileName: string,
	index: number,
	total: number
): string {
	const [base, ext] = splitBaseAndExt(fileName);
	const nn = pad2(index);
	const mm = pad2(total);
	return ext ? `${base}.part${nn}-${mm}.${ext}` : `${base}.part${nn}-${mm}`;
}

/** 分片按序号拼接（各片可能来自不同 Uint8Array 视图）。 */
export function concatBytes(partsList: Uint8Array[]): Uint8Array {
	const parts = partsList.filter(Boolean);
	let total = 0;
	for (const part of parts) total += part.length;
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		merged.set(part, offset);
		offset += part.length;
	}
	return merged;
}

/** FNV-1a 32bit 短 hash（照搬 IOTOObNoteMaker.js:65-76，手写补零避免 padStart 依赖）。 */
export function shortHash(bytes: Uint8Array): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < bytes.length; i += 1) {
		hash ^= bytes[i];
		hash =
			(hash +
				((hash << 1) +
					(hash << 4) +
					(hash << 7) +
					(hash << 8) +
					(hash << 24))) >>>
			0;
	}
	let hex = hash.toString(16);
	while (hex.length < 8) hex = "0" + hex;
	return hex;
}

/** Uint8Array → 独立 ArrayBuffer（兼容 subarray 视图，不把整块底层 buffer 写出去）。 */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(bytes.length);
	copy.set(bytes);
	return copy.buffer;
}

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)
		: {};
}

export interface AttachmentDownloadGroup {
	name: string;
	total: number;
	missing: number[];
	parts: Array<{ index: number; name: string; bytes: Uint8Array }>;
	meta: { chunks: number; size: number; hash: string };
}

export interface DownloadResult {
	ok: boolean;
	reason?: string;
	name?: string;
	missing?: number[];
	groups: AttachmentDownloadGroup[];
}

export interface RestoreOutcome {
	restored: number;
	raw: number;
	skipped: number;
	failed: number;
}

export interface AttachmentSyncerOptions {
	apiKey: string;
	apiUrlRoot: string;
	baseId: string;
	tableId: string;
	/** 逐文件进度事件；面板是唯一消费者，不传则静默。 */
	onEvent?: (event: FetchProgressEvent) => void;
}

export class AttachmentSyncer {
	private vault: AttachmentVault;
	private options: AttachmentSyncerOptions;

	constructor(vault: AttachmentVault, options: AttachmentSyncerOptions) {
		this.vault = vault;
		this.options = options;
	}

	/** 事件发送包一层 try/catch：面板异常绝不打断附件还原。 */
	private safeEmit(event: FetchProgressEvent): void {
		try {
			this.options.onEvent?.(event);
		} catch (error) {
			console.error("Fetch progress panel error:", error);
		}
	}

	/** 本源口径的 record API URL（签名 URL 过期时按 recordId 刷新用）。 */
	makeRecordApiUrl(recordId: string): string {
		const { apiUrlRoot, baseId, tableId } = this.options;
		return `${apiUrlRoot}${baseId}/${tableId}/${recordId}`;
	}

	/**
	 * 取单个附件字节；签名 URL（2h 过期）失败则按 recordId GET 单条记录刷新 URL 再试一次。
	 * 仍失败返回 null —— 交给上层缺片告警，绝不写半成品。
	 */
	async fetchAttachmentBytes(
		attachment: AttachmentLike,
		recordId: string,
		config: ResolvedAttachmentConfig
	): Promise<Uint8Array | null> {
		if (attachment && attachment.url) {
			try {
				const response = await fetch(attachment.url, { method: "GET" });
				if (response.ok) return new Uint8Array(await response.arrayBuffer());
			} catch (error) {
				console.error("attachment url fetch failed:", error);
			}
		}
		if (!recordId || !this.options.apiKey) return null;
		try {
			const response = await fetch(this.makeRecordApiUrl(recordId), {
				method: "GET",
				headers: { Authorization: "Bearer " + this.options.apiKey },
			});
			if (!response.ok) return null;
			const record = asRecord(await response.json());
			const fields = asRecord(record.fields);
			let refreshed: AttachmentLike | null = null;
			for (const key of Object.keys(fields)) {
				const list = fields[key];
				if (!Array.isArray(list)) continue;
				refreshed =
					(list as AttachmentLike[]).find(
						(item) => item && item.id === attachment?.id && item.url
					) || null;
				if (refreshed) break;
			}
			if (!refreshed || !refreshed.url) return null;
			const retry = await fetch(refreshed.url, { method: "GET" });
			if (!retry.ok) return null;
			return new Uint8Array(await retry.arrayBuffer());
		} catch (error) {
			console.error("refresh attachment url failed:", error);
			return null;
		}
	}

	/**
	 * 按附件名分组、按 index 排序、算 missing，逐片取字节。
	 * meta 的 chunks/size/hash 列名走 config.fieldNames（未改即默认英文）。
	 */
	async downloadAttachmentForRecord(
		recordId: string,
		fields: RecordFields,
		config: ResolvedAttachmentConfig
	): Promise<DownloadResult> {
		const attachments = (fields as Record<string, unknown>)[
			config.fieldNames.attachment
		];
		if (!Array.isArray(attachments) || !attachments.length) {
			return { ok: false, reason: "no-attachment", groups: [] };
		}

		const grouped = new Map<
			string,
			{ name: string; total: number; entries: Array<{ index: number; attachment: AttachmentLike }> }
		>();
		for (const raw of attachments) {
			const attachment = asRecord(raw) as AttachmentLike;
			const parsed = parsePartFileName(String(attachment.filename || ""));
			const name = parsed ? parsed.name : String(attachment.filename || "");
			const total = parsed ? parsed.total : 1;
			const index = parsed ? parsed.index : 1;
			if (!grouped.has(name)) {
				grouped.set(name, { name, total, entries: [] });
			}
			const group = grouped.get(name);
			if (group) group.entries.push({ index, attachment });
		}

		const groups: AttachmentDownloadGroup[] = [];
		const names = config.fieldNames;
		for (const group of grouped.values()) {
			group.entries.sort((a, b) => a.index - b.index);

			const present = new Set<number>(group.entries.map((entry) => entry.index));
			const missing: number[] = [];
			for (let i = 1; i <= group.total; i += 1) {
				if (!present.has(i)) missing.push(i);
			}

			const parts: AttachmentDownloadGroup["parts"] = [];
			for (const entry of group.entries) {
				const bytes = await this.fetchAttachmentBytes(
					entry.attachment,
					recordId,
					config
				);
				if (!bytes) {
					return {
						ok: false,
						reason: "fetch-failed",
						name: group.name,
						missing,
						groups,
					};
				}
				parts.push({
					index: entry.index,
					name: entry.attachment.filename || group.name,
					bytes,
				});
			}

			groups.push({
				name: group.name,
				total: group.total,
				missing,
				parts,
				meta: {
					chunks: Number((fields as Record<string, unknown>)[names.chunks]),
					size: Number((fields as Record<string, unknown>)[names.size]),
					hash: String((fields as Record<string, unknown>)[names.hash] || ""),
				},
			});
		}

		return { ok: true, groups };
	}

	/**
	 * skipDownload 早退；缺片原样落盘 + 告警、不拼错文件；
	 * 拼接前再按 index 排序；size/hash 双校验（缺列跳过校验、不做假阳性拦截）；
	 * 不符不写；成功才落盘。
	 */
	async restoreAttachmentFromRecord(
		recordId: string,
		fields: RecordFields,
		validFileName: string,
		extension: string,
		folderPath: string,
		config: ResolvedAttachmentConfig
	): Promise<RestoreOutcome> {
		const outcome: RestoreOutcome = {
			restored: 0,
			raw: 0,
			skipped: 0,
			failed: 0,
		};

		if (config.skipDownload) {
			outcome.skipped += 1;
			this.safeEmit({
				type: "item-error",
				text: t("Attachment download skipped: ") + validFileName,
			});
			return outcome;
		}

		const result = await this.downloadAttachmentForRecord(
			recordId,
			fields,
			config
		);
		if (!result.ok || !result.groups.length) {
			outcome.failed += 1;
			const prefix =
				result.reason === "no-attachment" || !result.groups.length
					? t("Attachment missing in field: ")
					: t("Attachment fetch failed: ");
			this.safeEmit({
				type: "item-error",
				text: prefix + validFileName + ` (${config.fieldNames.attachment})`,
			});
			return outcome;
		}

		for (const group of result.groups) {
			const targetName =
				result.groups.length === 1
					? `${validFileName}.${extension}`
					: group.name || `${validFileName}.${extension}`;
			const targetPath = `${folderPath}/${targetName}`;

			if (group.missing && group.missing.length) {
				for (const part of group.parts) {
					await this.writeAttachmentFileIfChanged(
						`${folderPath}/${part.name}`,
						part.bytes
					);
					outcome.raw += 1;
				}
				this.safeEmit({
					type: "item-error",
					text:
						t("Attachment parts incomplete, missing: ") +
						validFileName +
						" [" +
						group.missing.join(",") +
						"]",
				});
				continue;
			}

			const orderedParts = [...group.parts].sort(
				(a, b) => (a.index || 0) - (b.index || 0)
			);
			const bytes = concatBytes(orderedParts.map((part) => part.bytes));

			if (
				Number.isFinite(group.meta.size) &&
				group.meta.size > 0 &&
				group.meta.size !== bytes.length
			) {
				outcome.failed += 1;
				this.safeEmit({
					type: "item-error",
					text: t("Attachment size or hash mismatch: ") + validFileName,
				});
				continue;
			}
			if (group.meta.hash && group.meta.hash !== shortHash(bytes)) {
				outcome.failed += 1;
				this.safeEmit({
					type: "item-error",
					text: t("Attachment size or hash mismatch: ") + validFileName,
				});
				continue;
			}

			await this.writeAttachmentFileIfChanged(targetPath, bytes);
			outcome.restored += 1;
			this.safeEmit({
				type: "current-item",
				text:
					t("Attachment restored: ") +
					validFileName +
					` (${group.parts.length})`,
			});
		}

		return outcome;
	}

	/**
	 * 落盘附件字节：普通目录走 vault.create + vault.modifyBinary；
	 * 配置目录（.obsidian 开头）沿用 adapter 分支语义写二进制，不当文本处理。
	 */
	async writeAttachmentFileIfChanged(
		path: string,
		bytes: Uint8Array
	): Promise<void> {
		const data = toArrayBuffer(bytes);
		if (path.startsWith(".")) {
			const adapter = this.vault.adapter;
			if (adapter && typeof adapter.writeBinary === "function") {
				await adapter.writeBinary(path, data);
			} else if (adapter && typeof adapter.write === "function") {
				await adapter.write(path, bytes);
			}
			return;
		}

		let existing =
			typeof this.vault.getAbstractFileByPath === "function"
				? this.vault.getAbstractFileByPath(path)
				: this.vault.getFileByPath
				? this.vault.getFileByPath(path)
				: null;
		if (existing) {
			await this.vault.modifyBinary(existing, data);
			return;
		}
		await this.vault.create(path, "");
		existing =
			(typeof this.vault.getAbstractFileByPath === "function"
				? this.vault.getAbstractFileByPath(path)
				: this.vault.getFileByPath
				? this.vault.getFileByPath(path)
				: null) || { path };
		await this.vault.modifyBinary(existing, data);
	}
}
