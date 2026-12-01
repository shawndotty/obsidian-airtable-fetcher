/**
 * 附件列名映射（逐 fetchSource 可配）。
 *
 * 命名以新版 IOTO 源码为准：Attachment / AttachmentChunks / AttachmentSize /
 * AttachmentHash；其中后三列跨语言固定英文，其余三语各异。
 * 缺省（fieldNames 缺失）时全部走现状四列口径，确保老源行为零变化。
 */
import type {
	FetchSourceSetting,
	FieldNames,
	ResolvedAttachmentConfig,
	ResolvedFieldNames,
} from "./types";

export const FIELD_PRESETS: Record<string, FieldNames> = {
	"IOTO-英文": {
		title: "Title",
		content: "MD",
		subFolder: "SubFolder",
		folder: "Folder",
		extension: "Extension",
		attachment: "Attachment",
		chunks: "AttachmentChunks",
		size: "AttachmentSize",
		hash: "AttachmentHash",
		updatedTime: "UpdatedTime",
	},
	"IOTO-简中": {
		title: "标题",
		content: "MD",
		subFolder: "SubFolder",
		folder: "路径",
		extension: "扩展名",
		attachment: "附件",
		chunks: "AttachmentChunks",
		size: "AttachmentSize",
		hash: "AttachmentHash",
		updatedTime: "更新时间",
	},
	"IOTO-繁中": {
		title: "標題",
		content: "MD",
		subFolder: "SubFolder",
		folder: "路徑",
		extension: "擴展名",
		attachment: "附件",
		chunks: "AttachmentChunks",
		size: "AttachmentSize",
		hash: "AttachmentHash",
		updatedTime: "更新時間",
	},
};

/** 缺省列名：前四项即现状硬编码的四列，其余为新版 IOTO 的英文缺省。 */
export const DEFAULT_FIELD_NAMES: ResolvedFieldNames = {
	title: "Title",
	content: "MD",
	subFolder: "SubFolder",
	folder: "Folder",
	extension: "Extension",
	attachment: "Attachment",
	chunks: "AttachmentChunks",
	size: "AttachmentSize",
	hash: "AttachmentHash",
	updatedTime: "UpdatedIn",
};

/** 解析列名：先套预设，再逐项手改覆盖；未提供项保持缺省值。 */
export function resolveFieldNames(
	source?: FetchSourceSetting | null
): ResolvedFieldNames {
	const custom = source && source.attachmentSync && source.attachmentSync.fieldNames;
	const result: ResolvedFieldNames = { ...DEFAULT_FIELD_NAMES };
	if (!custom) return result;

	const apply = (mapping?: FieldNames): void => {
		if (!mapping) return;
		for (const key of Object.keys(mapping) as Array<keyof FieldNames>) {
			if (key === "preset") continue;
			const value = mapping[key];
			if (typeof value === "string" && value) {
				(result as unknown as Record<string, string>)[key] = value;
			}
		}
	};

	apply(custom.preset ? FIELD_PRESETS[custom.preset] : undefined);
	apply(custom);
	return result;
}

/** 解析附件配置：默认关；attachmentField 缺省取映射后的 attachment 列名。 */
export function resolveAttachmentConfig(
	source?: FetchSourceSetting | null
): ResolvedAttachmentConfig {
	const raw = source && source.attachmentSync;
	const fieldNames = resolveFieldNames(source);
	return {
		enabled: raw ? raw.enabled === true : false,
		attachmentField:
			(raw && raw.attachmentField) || fieldNames.attachment || "Attachment",
		extensions: (raw && raw.extensions) || [],
		skipDownload: raw ? raw.skipDownload === true : false,
		fieldNames,
	};
}
