// 类型定义文件，供 main.ts 等其他文件导入使用

/**
 * 附件记录列名映射（逐 fetchSource 可配）。
 * preset 取三套 IOTO 预设之一；其余字段可逐项手改覆盖预设值。
 */
export interface FieldNames {
	preset?: "IOTO-英文" | "IOTO-简中" | "IOTO-繁中";
	title?: string;
	content?: string;
	subFolder?: string;
	folder?: string;
	extension?: string;
	attachment?: string;
	chunks?: string;
	size?: string;
	hash?: string;
	updatedTime?: string;
}

/** 已解析的列名（每项都有值；缺省保持现状四列口径）。 */
export interface ResolvedFieldNames {
	title: string;
	content: string;
	subFolder: string;
	folder: string;
	extension: string;
	attachment: string;
	chunks: string;
	size: string;
	hash: string;
	updatedTime: string;
}

/** 逐获取源的附件同步配置（预埋阶段只放在 fetchSource 上，不新增设置页 UI）。默认关。 */
export interface AttachmentSyncConfig {
	enabled: boolean;
	attachmentField?: string;
	fieldNames?: FieldNames;
	extensions?: string[];
	skipDownload?: boolean;
}

/** 解析后的附件配置：所有可选项都有确定值，供取数/预检/下载/编排各层共用。 */
export interface ResolvedAttachmentConfig {
	enabled: boolean;
	attachmentField: string;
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
	// 新版 IOTO 附件记录字段（列名逐源可配，这里仅为可读的显式声明）
	Folder?: string;
	Extension?: string;
	Attachment?: unknown[];
	AttachmentChunks?: number | string;
	AttachmentSize?: number | string;
	AttachmentHash?: string;
	UpdatedTime?: number | string;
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
