import { App, Vault, Notice, normalizePath } from "obsidian";
import { t } from "./lang/helpers";
import {
	FetchSourceSetting,
	AirtableIds,
	RecordFields,
	Record,
	DateFilterOption,
	ResolvedAttachmentConfig,
	FetchProgressEvent,
} from "./types";
import type { AttachmentVault as VaultLike } from "./attachment-sync";
import { DateFilterSuggester } from "./suggesters";
import { resolveAttachmentConfig } from "./attachment-fields";
import { AttachmentSyncer, splitBaseAndExt } from "./attachment-sync";

/** 分页连续失败上限：杜绝 catch 不推进 offset 导致的死循环（Research §4.6 / P6）。 */
const MAX_FETCH_FAILURES = 3;

export class AirtableFetcher {
	private apiKey: string;
	apiUrlRoot: string;
	dataBaseIDs: AirtableIds;
	app: App;
	vault: Vault;
	/** 列预检缓存，按 fetchSource.id —— 防止多源同表但不同 apiKey/scope 串味。 */
	private columnsCache: Map<string, Set<string>> = new Map();

	constructor(
		private readonly fetchSource: FetchSourceSetting,
		app: App,
		/** 日期选择窗口出现后立即回调；用于收起命令侧的等待提示 */
		private readonly onDatePromptOpen?: () => void,
		/** 进度事件回调；面板是唯一消费者，取数器不关心 UI */
		private readonly onEvent?: (event: FetchProgressEvent) => void
	) {
		this.apiKey = fetchSource.apiKey;
		this.app = app;
		this.vault = app.vault;
		this.dataBaseIDs = this.extractAirtableIds(fetchSource.url);
		this.apiUrlRoot = `https://api.airtable.com/v0/`;
	}

	/** 进度事件只在需要时上抛；面板异常绝不能中断同步。 */
	private emit(event: FetchProgressEvent): void {
		try {
			this.onEvent?.(event);
		} catch (error) {
			console.error("Fetch progress panel error:", error);
		}
	}

	extractAirtableIds(url: string): AirtableIds {
		const regex =
			/https?:\/\/airtable\.com\/(app[^/]+)\/(tbl[^/]+)(?:\/(viw[^/?]+))?/;
		const match = url.match(regex);
		if (!match) {
			return { baseId: "", tableId: "", viewId: "" };
		}
		return {
			baseId: match[1] || "",
			tableId: match[2] || "",
			viewId: match[3] || "",
		};
	}

	makeApiUrl(airtableIds: AirtableIds): string {
		return `${this.apiUrlRoot}${airtableIds.baseId}/${airtableIds.tableId}?view=${airtableIds.viewId}`;
	}

	private uniqueNonEmpty(values: Array<string | undefined | null>): string[] {
		const result: string[] = [];
		for (const value of values) {
			if (value && result.indexOf(value) === -1) result.push(value);
		}
		return result;
	}

	async fetchData(
		config: ResolvedAttachmentConfig = resolveAttachmentConfig(this.fetchSource)
	): Promise<Record[] | null> {
		const names = config.fieldNames;
		// 两个分支不合并：附件四列塞进普通表会触发 Airtable 422。
		// 列名统一走 config.fieldNames（未改即默认），两分支都按它取列。
		const baseFields = config.enabled
			? this.uniqueNonEmpty([
					names.title,
					names.content,
					names.subFolder,
					names.extension,
			])
			: this.uniqueNonEmpty([
					names.title,
					names.content,
					names.subFolder,
					names.updatedIn,
			]);
		const fields = config.enabled
			? this.uniqueNonEmpty([
					...baseFields,
					names.attachment,
					names.chunks,
					names.size,
					names.hash,
			])
			: baseFields;

		let dateFilterOption: DateFilterOption | null = null;
		let dateFilterFormula = "";
		const suggester = new DateFilterSuggester(this.app);
		dateFilterOption = await new Promise<DateFilterOption | null>((resolve) => {
			let settled = false;
			const finish = (value: DateFilterOption | null) => {
				if (settled) return;
				settled = true;
				resolve(value);
			};
			suggester.onChooseItem = (item) => {
				finish(item);
				return item;
			};
			// Esc / 点遮罩只触发 onClose；但真实 Obsidian 的回车选中也是先 close()
			// 再 onChooseSuggestion → onChooseItem。此处若同步 resolve(null) 会抢在
			// 选中之前误判为取消，故延到下一轮，让同一轮随后触发的 onChooseItem 先落定。
			suggester.onClose = () => {
				setTimeout(() => finish(null), 0);
			};
			suggester.open();
			this.onDatePromptOpen?.();
		});
		// 用户取消：返回 null，交由上层短路；面板由 main.ts 的 finally 兜底销毁
		if (!dateFilterOption) return null;
		// 附件源不生成日期公式：附件表没有 UpdatedIn，生成会整表报错。
		// 未开附件时日期列名走 fieldNames.updatedIn（未改即 UpdatedIn，现状零变化）。
		// value !== 99 恒真是既有行为，不顺手修。
		if (!config.enabled && dateFilterOption && dateFilterOption.value !== 99) {
			const formula = `{${names.updatedIn}} <= ${dateFilterOption.value}`;
			dateFilterFormula = `&filterByFormula=${encodeURIComponent(formula)}`;
		}
		const url = `${this.makeApiUrl(this.dataBaseIDs)}&${fields
			.map((field) => `fields%5B%5D=${encodeURIComponent(field)}`)
			.join("&")}${dateFilterFormula}&offset=`;
		const records = await this.getAllRecordsFromTable(url);
		return records;
	}

	/**
	 * 列预检：meta 端点取列名集合；取不到（scope 不足/网络失败）返回 true 跳过预检；
	 * 取到但缺必需列时 Notice 并跳过整源。成功结果按 fetchSource.id 缓存。
	 */
	async precheckColumns(config: ResolvedAttachmentConfig): Promise<boolean> {
		const { baseId, tableId } = this.dataBaseIDs;
		if (!baseId || !tableId) return true;
		const cacheKey = this.fetchSource.id || `${baseId}:${tableId}`;
		const cached = this.columnsCache.get(cacheKey);
		if (cached) return this.hasRequiredColumns(cached, config);

		try {
			const url = `https://api.airtable.com/v0/meta/bases/${baseId}/tables`;
			const response = await fetch(url, {
				method: "GET",
				headers: { Authorization: "Bearer " + this.apiKey },
			});
			if (!response.ok) return true;
			const data = await response.json();
			const tables =
				data && Array.isArray((data as { tables?: unknown }).tables)
					? ((data as { tables: unknown[] }).tables)
					: [];
			const table = tables.find(
				(candidate) =>
					candidate &&
					typeof candidate === "object" &&
					(candidate as { id?: string }).id === tableId
			) as { fields?: Array<{ name?: string }> } | undefined;
			const columns = new Set<string>();
			for (const field of (table && table.fields) || []) {
				if (field && field.name) columns.add(field.name);
			}
			this.columnsCache.set(cacheKey, columns);
			return this.hasRequiredColumns(columns, config);
		} catch (error) {
			console.error("fetchTableColumns failed:", error);
			return true;
		}
	}

	private hasRequiredColumns(
		columns: Set<string>,
		config: ResolvedAttachmentConfig
	): boolean {
		const names = config.fieldNames;
		const required = this.uniqueNonEmpty([
			names.title,
			names.attachment,
			names.chunks,
			names.size,
			names.hash,
		]);
		const missing = required.filter((name) => !columns.has(name));
		if (missing.length) {
			new Notice(
				t("Required columns missing, fetch source skipped: ") +
					missing.join(", ")
			);
			return false;
		}
		return true;
	}

	/** 外部字段进文件系统前的边界校验：拒绝 ..、绝对路径、盘符。 */
	private sanitizeExternalPath(value: unknown): string {
		if (typeof value !== "string" || !value) return "";
		const segments = value.split(/[\\/]/);
		if (
			segments.some((segment) => segment === "..") ||
			value.startsWith("/") ||
			value.startsWith("\\") ||
			/^[A-Za-z]:/.test(value)
		) {
			new Notice(t("Unsafe path ignored: ") + value);
			return "";
		}
		return value;
	}

	/**
	 * 目录 = 源目标路径 + 记录里的 subFolder（列名走 fieldNames）。
	 * subFolder 经边界校验：非法值（.. / 绝对路径 / 盘符）忽略并提示，不用它落盘。
	 */
	private resolveFolderPath(
		note: RecordFields,
		config: ResolvedAttachmentConfig,
		directoryRootPath: string
	): string {
		const names = config.fieldNames;
		const rawSub =
			names.subFolder in note ? note[names.subFolder] : note.SubFolder;
		const safeSub = this.sanitizeExternalPath(rawSub);
		return directoryRootPath + (safeSub ? `/${safeSub}` : "");
	}

	async createOrUpdateNotesInOBFromSourceTable(
		fetchSource: FetchSourceSetting
	): Promise<void> {
		const directoryRootPath = fetchSource.path;
		const config = resolveAttachmentConfig(this.fetchSource);

		// 先预检、再取数；缺列时整源跳过，避免逐文件静默失败
		if (config.enabled && !(await this.precheckColumns(config))) return;

		this.emit({ type: "stage-start", stage: "fetch" });
		const records = await this.fetchData(config);
		if (!records) return; // 日期选择被取消：直接退出，不进入写入阶段、不发 finished/fail
		let notesToCreateOrUpdate: Record[] = records;
		const total = records.length;
		this.emit({ type: "stage-start", stage: "write", total });

		const syncer = config.enabled
			? new AttachmentSyncer(this.vault as unknown as VaultLike, {
					apiKey: this.apiKey,
					apiUrlRoot: this.apiUrlRoot,
					baseId: this.dataBaseIDs.baseId,
					tableId: this.dataBaseIDs.tableId,
					onEvent: (event) => this.emit(event),
			})
			: null;

		let created = 0;
		let updated = 0;
		let failed = 0;
		let skipped = 0;
		let done = 0;

		while (notesToCreateOrUpdate.length > 0) {
			const toDealNotes = notesToCreateOrUpdate.slice(0, 10);
			for (const record of toDealNotes) {
				const note = record.fields;
				const names = config.fieldNames;
				const titleValue = note[names.title];
				const validFileName = this.convertToValidFileName(
					typeof titleValue === "string" ? titleValue : String(titleValue ?? "")
				);
				const folderPath = this.resolveFolderPath(
					note,
					config,
					directoryRootPath
				);
				await this.createPathIfNeeded(folderPath);

				const attachments = note[names.attachment];
				const extensionValue = note[names.extension];
				let extension =
					typeof extensionValue === "string" ? extensionValue : "";
				if (!extension && Array.isArray(attachments) && attachments.length) {
					const first = attachments[0] as { filename?: string };
					if (first && first.filename) {
						extension = splitBaseAndExt(first.filename)[1];
					}
				}

				if (
					syncer &&
					Array.isArray(attachments) &&
					attachments.length &&
					extension &&
					extension !== "md"
				) {
					const outcome = await syncer.restoreAttachmentFromRecord(
						record.id || "",
						note,
						validFileName,
						extension,
						folderPath,
						config
					);
					created += outcome.restored;
					updated += outcome.raw;
					skipped += outcome.skipped;
					failed += outcome.failed;
					continue;
				}

				// .md 分支：扩展名与正文走 fieldNames；未开附件不请求 Extension，恒为 md
				const extValue = note[names.extension];
				const noteExtension =
					names.extension in note && typeof extValue === "string" && extValue
						? extValue
						: "md";
				const notePath = `${folderPath}/${validFileName}.${noteExtension}`;
				const noteExists = await this.vault.adapter.exists(notePath);
				const contentValue = note[names.content];
				const noteContent =
					typeof contentValue === "string" ? contentValue : "";
				if (!noteExists) {
					await this.vault.create(notePath, noteContent as string);
					created += 1;
				} else if (noteExists && notePath.startsWith(".")) {
					try {
						await this.vault.adapter.write(notePath, noteContent);
						updated += 1;
					} catch (r) {
						failed += 1;
						new Notice(
							t("Failed to write file: {{error}}", {
								error: r instanceof Error ? r.message : String(r),
							})
						);
					}
				} else {
					const file = this.app.vault.getFileByPath(notePath);
					if (file) {
						await this.vault.modify(file, noteContent as string);
						await new Promise((r) => setTimeout(r, 100));
						updated += 1;
					} else {
						failed += 1;
					}
				}
			}
			done += toDealNotes.length;
			notesToCreateOrUpdate = notesToCreateOrUpdate.slice(10);
			this.emit({ type: "write-progress", done, total });
		}

		this.emit({ type: "finished", created, updated, failed, skipped });
	}

	convertToValidFileName(fileName: string): string {
		return fileName.replace(/[/|\\:'"()（）{}<>.*]/g, "-").trim();
	}

	async createPathIfNeeded(folderPath: string): Promise<void> {
		const directoryExists = await this.vault.adapter.exists(folderPath);
		if (!directoryExists) {
			await this.vault.createFolder(normalizePath(folderPath));
		}
	}

	async getAllRecordsFromTable(url: string): Promise<Record[]> {
		let records: Record[] = [];
		let offset = "";
		let pages = 0;
		let consecutiveFailures = 0;
		for (;;) {
			try {
				const response = await fetch(url + offset, {
					method: "GET",
					headers: { Authorization: `Bearer ${this.apiKey}` },
				});
				const responseData = await response.json();
				const responseObj = { json: responseData };
				const data = responseObj.json as { records?: Record[]; offset?: string };
				records = records.concat(data.records || []);
				pages += 1;
				this.emit({ type: "fetch-progress", pages, records: records.length });
				offset = data.offset || "";
				consecutiveFailures = 0;
				if (!offset) break;
			} catch (error) {
				console.error(error);
				consecutiveFailures += 1;
				if (consecutiveFailures >= MAX_FETCH_FAILURES) {
					new Notice(
						t("Fetch failed repeatedly, stopped: ") + MAX_FETCH_FAILURES
					);
					break;
				}
				// 保留当前 offset 重试（第一页 offset 为空则重试同一页），上限兜底杜绝死循环
			}
		}
		return records;
	}
}
