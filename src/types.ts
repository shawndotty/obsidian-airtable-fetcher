// 类型定义文件，供 main.ts 等其他文件导入使用

/** 取数用的字段列名（逐获取源可覆盖；未配置时用默认英文列名）。 */
export interface ResolvedFieldNames {
	title: string;
	content: string;
	subFolder: string;
	extension: string;
	attachment: string;
	chunks: string;
	size: string;
	hash: string;
	updatedIn: string;
}

/** 逐获取源的附件同步配置（已在编辑模态框中提供设置项）。默认关。 */
export interface AttachmentSyncConfig {
	enabled: boolean;
	extensions?: string[];
	skipDownload?: boolean;
}

/** 解析后的附件配置：所有可选项都有确定值，供取数/预检/下载/编排各层共用。 */
export interface ResolvedAttachmentConfig {
	enabled: boolean;
	extensions: string[];
	skipDownload: boolean;
	fieldNames: ResolvedFieldNames;
}

export interface FetchSourceSetting {
	name: string;
	url: string;
	apiKey: string;
	path: string;
	id?: string;
	willExport: boolean;
	attachmentSync?: AttachmentSyncConfig;
	/** 逐获取源的字段列名覆盖；挂顶层、与 attachmentSync 解耦，未配置回退默认。 */
	fieldNames?: Partial<ResolvedFieldNames>;
}

export interface ObAirtableFetcherSettings {
	fetchSources: FetchSourceSetting[];
}

export interface AirtableIds {
	baseId: string;
	tableId: string;
	viewId: string;
}

export interface RecordFields {
	[key: string]: unknown;
	Title?: string;
	MD?: string;
	SubFolder?: string;
	UpdatedIn?: number;
	// 新版 IOTO 附件记录字段（列名可通过 fieldNames 自定义，这里仅为可读的显式声明）
	Extension?: string;
	Attachment?: unknown[];
	AttachmentChunks?: number | string;
	AttachmentSize?: number | string;
	AttachmentHash?: string;
}

export interface Record {
	id?: string;
	fields: RecordFields;
}

export interface DateFilterOption {
	id: string;
	name: string;
	value: number;
}

/** 获取过程的进度事件：AirtableFetcher / AttachmentSyncer 只上报，面板只展示。 */
export type FetchProgressEvent =
	| { type: "stage-start"; stage: "fetch" | "write"; total?: number }
	| { type: "fetch-progress"; pages: number; records: number }
	| { type: "write-progress"; done: number; total: number }
	| { type: "current-item"; text: string }
	| { type: "item-error"; text: string }
	| {
			type: "finished";
			created: number;
			updated: number;
			failed: number;
			skipped: number;
	};
