/**
 * 附件列名：本期统一固定英文，不提供预设 / 自定义列名。
 *
 * 命名以新版 IOTO 源码为准。列名是取数 / 预检 / 下载各层共用的唯一来源；
 * data.json 里残留的 fieldNames / attachmentField 一律忽略，不迁移、不报错。
 */
import type {
	FetchSourceSetting,
	ResolvedAttachmentConfig,
	ResolvedFieldNames,
} from "./types";

/** 固定英文列名（§0.0 的唯一口径）。 */
export const ATTACHMENT_FIELD_NAMES: ResolvedFieldNames = {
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
};

/** 解析附件配置：默认关；列名恒为固定英文常量。 */
export function resolveAttachmentConfig(
	source?: FetchSourceSetting | null
): ResolvedAttachmentConfig {
	const raw = source && source.attachmentSync;
	return {
		enabled: raw ? raw.enabled === true : false,
		extensions: (raw && raw.extensions) || [],
		skipDownload: raw ? raw.skipDownload === true : false,
		fieldNames: ATTACHMENT_FIELD_NAMES,
	};
}

/** 不可变更新：开启 / 关闭附件下载，保留已有子字段。 */
export function setAttachmentEnabled(
	source: FetchSourceSetting,
	enabled: boolean
): FetchSourceSetting {
	const attachmentSync = { ...(source.attachmentSync || { enabled: false }) };
	attachmentSync.enabled = enabled;
	return { ...source, attachmentSync };
}

/** 不可变更新：设置 skipDownload，保留已有子字段。 */
export function setAttachmentSkipDownload(
	source: FetchSourceSetting,
	skip: boolean
): FetchSourceSetting {
	const attachmentSync = { ...(source.attachmentSync || { enabled: false }) };
	attachmentSync.skipDownload = skip;
	return { ...source, attachmentSync };
}
