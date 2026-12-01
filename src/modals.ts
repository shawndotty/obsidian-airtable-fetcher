import { App, Modal, Setting } from "obsidian";
import { t } from "./lang/helpers";
import { FetchSourceSetting, ResolvedFieldNames } from "./types";
import {
	DEFAULT_FIELD_NAMES,
	setAttachmentEnabled,
	setAttachmentSkipDownload,
	setFieldName,
} from "./attachment-fields";
import { setIcon } from "obsidian";

export class FetchSourceEditModal extends Modal {
	private fetchSource: FetchSourceSetting;
	private onSave: (fetchSource: FetchSourceSetting) => void;

	constructor(
		app: App,
		fetchSource: FetchSourceSetting,
		onSave: (fetchSource: FetchSourceSetting) => void
	) {
		super(app);
		// 显式展开嵌套层：attachmentSync / fieldNames 是共享引用，浅拷贝会让「取消」也生效
		this.fetchSource = {
			...fetchSource,
			attachmentSync: fetchSource.attachmentSync
				? { ...fetchSource.attachmentSync }
				: undefined,
			fieldNames: fetchSource.fieldNames
				? { ...fetchSource.fieldNames }
				: undefined,
		};
		this.onSave = onSave;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.addClass("fetch-source-edit-modal");

		// 设置标题
		this.titleEl.setText(t("Edit Fetch Source"));

		// 创建表单
		this.createForm(contentEl);
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}

	private createForm(container: HTMLElement) {
		// 名称设置
		new Setting(container)
			.setName(t("Fetch Source Name"))
			.setDesc(t("A descriptive name for this fetch source"))
			.addText((text) =>
				text
					.setPlaceholder(t("Enter fetch source name"))
					.setValue(this.fetchSource.name)
					.onChange((value) => {
						this.fetchSource.name = value;
					})
			);

		// URL设置
		new Setting(container)
			.setName(t("Fetch Source URL"))
			.setDesc(t("The Airtable URL For This Fetch Source"))
			.addText((text) =>
				text
					.setPlaceholder(t("https://airtable.com/app..."))
					.setValue(this.fetchSource.url)
					.onChange((value) => {
						this.fetchSource.url = value;
					})
			)
			.addExtraButton((btn) =>
				btn
					.setIcon("external-link")
					.setTooltip(t("Open URL in browser"))
					.onClick(() => {
						if (this.fetchSource.url) window.open(this.fetchSource.url);
					})
			);

		// API Key设置
		new Setting(container)
			.setName(t("API Key"))
			.setDesc(t("Your Airtable API key"))
			.addText((text) => {
				// Set initial type to password for security
				text.inputEl.type = "password";

				text.setPlaceholder(t("Enter your API key"))
					.setValue(this.fetchSource.apiKey)
					.onChange((value) => {
						this.fetchSource.apiKey = value;
					});

				// Add a container for relative positioning
				const container = text.inputEl.parentElement;
				if (container) {
					container.addClass("api-key-container");

					// Create the visibility toggle button
					const visibilityBtn = container.createEl("button", {
						cls: "clickable-icon visibility-toggle-btn",
						attr: {
							"aria-label": t("Toggle API key visibility"),
						},
					});

					// Initial state: key is hidden, show 'eye-off' icon
					setIcon(visibilityBtn, "eye-off");
					let isVisible = false;

					visibilityBtn.addEventListener("click", (e) => {
						e.preventDefault();
						isVisible = !isVisible;
						if (isVisible) {
							// If key is now visible, show 'eye' icon
							text.inputEl.type = "text";
							setIcon(visibilityBtn, "eye");
						} else {
							// If key is now hidden, show 'eye-off' icon
							text.inputEl.type = "password";
							setIcon(visibilityBtn, "eye-off");
						}
					});
				}
			});

		// Path设置
		new Setting(container)
			.setName(t("Target Path"))
			.setDesc(t("The folder path where notes will be created"))
			.addText((text) =>
				text
					.setPlaceholder(t("e.g., My Notes/Airtable"))
					.setValue(this.fetchSource.path)
					.onChange((value) => {
						this.fetchSource.path = value;
					})
			);

		// Export Toggle
		new Setting(container)
			.setName(t("Include in Export"))
			.setDesc(t("Whether to include this fetch source when exporting"))
			.addToggle((toggle) =>
				toggle
					.setValue(this.fetchSource.willExport)
					.onChange((value) => {
						this.fetchSource.willExport = value;
					})
			);

		// 附件下载分区：开关 + 按需显示的全宽说明
		new Setting(container)
			.setName(t("Enable attachment download"))
			.addToggle((toggle) =>
				toggle
					.setValue(this.fetchSource.attachmentSync?.enabled === true)
					.onChange((value) => {
						this.fetchSource = setAttachmentEnabled(
							this.fetchSource,
							value
						);
						descEl.style.display = value ? "" : "none";
					})
			);
		const descEl = container.createEl("div", {
			cls: "setting-item-description attachment-download-description",
			text: t(
				"Enable this when the table uses the attachment columns: Title, Attachment, AttachmentChunks, AttachmentSize and AttachmentHash (or your custom names). Enabled sources restore attachments as files instead of .md notes."
			),
		});
		descEl.style.display =
			this.fetchSource.attachmentSync?.enabled === true ? "" : "none";

		// 顶层「高级」：跳过附件下载 + 字段自定义（方案 B）
		const advanced = container.createEl("details", {
			cls: "fetch-source-advanced",
		});
		advanced.createEl("summary", { text: t("Advanced") });
		new Setting(advanced)
			.setName(t("Skip downloading attachments"))
			.addToggle((toggle) =>
				toggle
					.setValue(
						this.fetchSource.attachmentSync?.skipDownload === true
					)
					.onChange((value) => {
						this.fetchSource = setAttachmentSkipDownload(
							this.fetchSource,
							value
						);
					})
			);

		// 字段自定义（唯一入口）：9 项统一字段表，留空 = 默认值
		const fieldDetails = advanced.createEl("details", {
			cls: "field-names-advanced",
		});
		fieldDetails.createEl("summary", { text: t("Field names") });
		new Setting(fieldDetails).setDesc(
			t("Leave empty to use the default column name")
		);
		const attachmentRelated = new Set([
			"attachment",
			"chunks",
			"size",
			"hash",
		]);
		for (const key of Object.keys(
			DEFAULT_FIELD_NAMES
		) as Array<keyof ResolvedFieldNames>) {
			const row = new Setting(fieldDetails).setName(key);
			if (attachmentRelated.has(key)) {
				row.setDesc(t("Attachment-related"));
			}
			row.addText((text) =>
				text
					.setPlaceholder(DEFAULT_FIELD_NAMES[key])
					.setValue(this.fetchSource.fieldNames?.[key] ?? "")
					.onChange((value) => {
						this.fetchSource = setFieldName(
							this.fetchSource,
							key,
							value
						);
					})
			);
		}

		// 按钮容器
		const buttonContainer = container.createEl("div", {
			cls: "modal-button-container",
		});

		// 保存按钮
		buttonContainer
			.createEl("button", {
				text: t("Save"),
				cls: "mod-cta",
			})
			.addEventListener("click", () => {
				this.onSave(this.fetchSource);
				this.close();
			});

		// 取消按钮
		buttonContainer
			.createEl("button", {
				text: t("Cancel"),
			})
			.addEventListener("click", () => {
				this.close();
			});
	}
}
