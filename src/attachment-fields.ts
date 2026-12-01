/**
 * 取数字段列名：默认英文，逐获取源可在编辑模态框覆盖（fieldNames）。
 *
 * 列名是取数 / 预检 / 下载各层共用的唯一来源。resolveFieldNames 只遍历默认键的
 * 白名单：data.json 里残留的 preset / attachmentField / folder / updatedTime 一律
 * 忽略，不迁移、不报错；未配置（或只改了部分键）时自动回退默认值。
 */
import type {
	FetchSourceSetting,
	ResolvedAttachmentConfig,
	ResolvedFieldNames,
} from "./types";

/** 默认列名（9 项，逐源可覆盖）。 */
export const DEFAULT_FIELD_NAMES: ResolvedFieldNames = {
	title: "Title",
	content: "MD",
	subFolder: "SubFolder",
	extension: "Extension",
	attachment: "Attachment",
	chunks: "AttachmentChunks",
	size: "AttachmentSize",
	hash: "AttachmentHash",
	updatedIn: "UpdatedIn",
};

/**
 * 解析逐源字段列名：只遍历默认对象的键，仅接受非空字符串；返回新对象，
 * 绝不返回共享常量引用。旧残留键（preset / attachmentField / folder 等）自动忽略。
 */
export function resolveFieldNames(
	source?: FetchSourceSetting | null
): ResolvedFieldNames {
	const result = { ...DEFAULT_FIELD_NAMES };
	const overrides = source && source.fieldNames;
	if (overrides) {
		for (const key of Object.keys(DEFAULT_FIELD_NAMES) as Array<keyof ResolvedFieldNames>) {
			const value = (overrides as Record<string, unknown>)[key];
			if (typeof value === "string" && value.trim() !== "") {
				result[key] = value;
			}
		}
	}
	return result;
}

/** 不可变更新：设置单个字段列名；trim 后空串表示删除该覆盖（回退默认）。 */
export function setFieldName(
	source: FetchSourceSetting,
	key: keyof ResolvedFieldNames,
	value: string
): FetchSourceSetting {
	const fieldNames = { ...(source.fieldNames || {}) };
	const trimmed = value.trim();
	if (trimmed) {
		fieldNames[key] = trimmed;
	} else {
		delete fieldNames[key];
	}
	return { ...source, fieldNames };
}

/** 解析附件配置：默认关；字段列名走 resolveFieldNames()，未配置即默认。 */
export function resolveAttachmentConfig(
	source?: FetchSourceSetting | null
): ResolvedAttachmentConfig {
	const raw = source && source.attachmentSync;
	return {
		enabled: raw ? raw.enabled === true : false,
		extensions: (raw && raw.extensions) || [],
		skipDownload: raw ? raw.skipDownload === true : false,
		fieldNames: resolveFieldNames(source),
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
