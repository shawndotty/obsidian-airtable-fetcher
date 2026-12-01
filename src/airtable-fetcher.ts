import { App, Vault, Notice, normalizePath } from "obsidian";
import { t } from "./lang/helpers";
import {
	FetchSourceSetting,
	AirtableIds,
	RecordFields,
	Record,
	DateFilterOption,
	ResolvedAttachmentConfig,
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

	constructor(private readonly fetchSource: FetchSourceSetting, app: App) {
		this.apiKey = fetchSource.apiKey;
		this.app = app;
		this.vault = app.vault;
		this.dataBaseIDs = this.extractAirtableIds(fetchSource.url);
		this.apiUrlRoot = `https://api.airtable.com/v0/`;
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
	): Promise<Record[]> {
		const names = config.fieldNames;
		const hasMapping = !!(
			this.fetchSource.attachmentSync &&
			this.fetchSource.attachmentSync.fieldNames
		);
		// 缺省严格保持现状四列；有映射时按映射生成，附件源再追加四列
		const baseFields = hasMapping
			? this.uniqueNonEmpty([
					names.title,
					names.content,
					names.subFolder,
					names.folder,
					names.extension,
					names.updatedTime,
			])
			: ["Title", "MD", "SubFolder", "UpdatedIn"];
		const fields = config.enabled
			? this.uniqueNonEmpty([
					...baseFields,
					config.attachmentField,
					names.chunks,
					names.size,
					names.hash,
			])
			: baseFields;

		let dateFilterOption: DateFilterOption | null = null;
		let dateFilterFormula = "";
		const suggester = new DateFilterSuggester(this.app);
		dateFilterOption = await new Promise<DateFilterOption>((resolve) => {
			suggester.onChooseItem = (item) => {
				resolve(item);
				return item;
			};
			suggester.open();
		});
		// 附件源不生成日期公式：新版附件表没有 UpdatedIn，生成会整表报错。
		// 未开附件时公式与现状逐字一致（value !== 99 恒真是既有行为，不顺手修）。
		if (!config.enabled && dateFilterOption && dateFilterOption.value !== 99) {
			const formula = `{UpdatedIn} <= ${dateFilterOption.value}`;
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
			config.attachmentField,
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
	 * 目录优先级：folder（完整 vault 路径，做 isPathUnder 等价判定后拼到目标根）
	 * → path + subFolder → path。未开附件时保持现状口径。
	 */
	private resolveFolderPath(
		note: RecordFields,
		config: ResolvedAttachmentConfig,
		directoryRootPath: string
	): string {
		const names = config.fieldNames;
		if (config.enabled) {
			const safe = this.sanitizeExternalPath(note[names.folder]);
			if (safe) {
				const root = normalizePath(directoryRootPath);
				const folder = normalizePath(safe);
				if (!root || folder === root || folder.startsWith(root + "/")) {
					return folder;
				}
				return root ? `${root}/${folder}` : folder;
			}
		}
		const subFolderValue =
			names.subFolder in note ? note[names.subFolder] : note.SubFolder;
		const subFolder =
			typeof subFolderValue === "string" && subFolderValue
				? subFolderValue
				: "";
		return directoryRootPath + (subFolder ? `/${subFolder}` : "");
	}

	async createOrUpdateNotesInOBFromSourceTable(
		fetchSource: FetchSourceSetting
	): Promise<void> {
		const directoryRootPath = fetchSource.path;
		const config = resolveAttachmentConfig(this.fetchSource);

		// 先预检、再取数；缺列时整源跳过，避免逐文件静默失败
		if (config.enabled && !(await this.precheckColumns(config))) return;

		const records: Record[] = await this.fetchData(config);
		let notesToCreateOrUpdate: Record[] = records;
		console.dir(notesToCreateOrUpdate);
		new Notice(
			t("There are {{count}} files needed to be updated or created.", {
				count: notesToCreateOrUpdate.length.toString(),
			})
		);

		const syncer = config.enabled
			? new AttachmentSyncer(this.vault as unknown as VaultLike, {
					apiKey: this.apiKey,
					apiUrlRoot: this.apiUrlRoot,
					baseId: this.dataBaseIDs.baseId,
					tableId: this.dataBaseIDs.tableId,
			})
			: null;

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

				const attachments = note[config.attachmentField];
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
					await syncer.restoreAttachmentFromRecord(
						record.id || "",
						note,
						validFileName,
						extension,
						folderPath,
						config
					);
					continue;
				}

				// 现有 .md 分支逐字保留（未开附件时行为零变化）
				const noteExtension = "Extension" in note ? note.Extension : "md";
				const notePath = `${folderPath}/${validFileName}.${noteExtension}`;
				const noteExists = await this.vault.adapter.exists(notePath);
				const noteContent = note.MD ? note.MD : "";
				if (!noteExists) {
					await this.vault.create(notePath, noteContent as string);
				} else if (noteExists && notePath.startsWith(".")) {
					await this.vault.adapter
						.write(notePath, noteContent)
						.catch((r: unknown) => {
							new Notice(
								t("Failed to write file: {{error}}", {
									error:
										r instanceof Error ? r.message : String(r),
								})
							);
						});
				} else {
					const file = this.app.vault.getFileByPath(notePath);
					if (file) {
						await this.vault.modify(file, noteContent as string);
						await new Promise((r) => setTimeout(r, 100));
					}
				}
			}
			notesToCreateOrUpdate = notesToCreateOrUpdate.slice(10);
			if (notesToCreateOrUpdate.length) {
				new Notice(
					t("There are {{count}} files needed to be processed.", {
						count: notesToCreateOrUpdate.length.toString(),
					})
				);
			} else {
				new Notice(t("All Finished."));
			}
		}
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
				new Notice(
					t("Got {{count}} records", {
						count: records.length.toString(),
					})
				);
				offset = data.offset || "";
				consecutiveFailures = 0;
				if (!offset) break;
			} catch (error) {
				console.dir(error);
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
