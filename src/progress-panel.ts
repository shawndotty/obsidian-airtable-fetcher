/**
 * 获取过程的悬浮进度面板（非 Modal：不抢焦点、不挡操作）。
 *
 * 参考 `ioto-update/src/ui/progress-panel.ts` 的骨架裁剪而来：
 * 直接挂 `document.body`，层级用 `--layer-notice`，压在设置弹窗之上。
 * 面板只消费 `FetchProgressEvent`，自己不做任何业务判定；
 * 拉取阶段总数未知用不确定态条纹动画，写入阶段用精确百分比。
 */

import { setIcon } from "obsidian";
import { t } from "./lang/helpers";
import type { FetchProgressEvent } from "./types";

/** 明细行上限：防大表错误过多把面板撑爆。 */
const MAX_DETAIL_ROWS = 50;
/** 成功完成后面板停留时长：太短会看不清结果。 */
const FINISH_DISMISS_MS = 2500;

export class FetchProgressPanel {
	private containerEl: HTMLElement;
	private barFillEl: HTMLElement;
	private counterEl: HTMLElement;
	private currentEl: HTMLElement;
	private listEl: HTMLElement;
	private total = 0;
	private done = 0;
	/** 进度条当前值：取历史最大值，保证宽度不回退。 */
	private barValue = 0;
	private detailRows = 0;
	private dismissTimer: number | null = null;
	private destroyed = false;
	/** finished / fail 已到达：finally 里的 disposeIfPending 不再兜底销毁。 */
	private settled = false;

	constructor(title: string) {
		this.containerEl = document.body.createDiv({ cls: "ioto-fetch-panel" });

		const headerEl = this.containerEl.createDiv({ cls: "ioto-fp-header" });
		headerEl.createSpan({ cls: "ioto-fp-title", text: title });
		const closeEl = headerEl.createEl("button", {
			cls: "clickable-icon ioto-fp-close",
			attr: { type: "button", "aria-label": "Close", title: "Close" },
		});
		setIcon(closeEl, "x");
		closeEl.addEventListener("click", () => this.destroy());

		const barEl = this.containerEl.createDiv({ cls: "ioto-fp-bar" });
		this.barFillEl = barEl.createDiv({ cls: "ioto-fp-bar-fill" });

		const metaEl = this.containerEl.createDiv({ cls: "ioto-fp-meta" });
		this.counterEl = metaEl.createSpan({ cls: "ioto-fp-counter", text: "" });
		this.currentEl = metaEl.createSpan({ cls: "ioto-fp-current", text: "" });

		this.listEl = this.containerEl.createDiv({ cls: "ioto-fp-list" });
	}

	handle(event: FetchProgressEvent): void {
		if (this.destroyed) return;
		try {
			switch (event.type) {
				case "stage-start":
					if (event.stage === "fetch") {
						this.setIndeterminate(true);
						this.setCurrent(t("Fetching..."));
					} else {
						this.setIndeterminate(false);
						this.total = event.total ?? 0;
						this.done = 0;
						this.barValue = 0;
						this.applyBar(0);
						this.renderCounter();
						this.setCurrent(
							t("Writing notes {{done}}/{{total}}", {
								done: "0",
								total: this.total.toString(),
							})
						);
					}
					break;

				case "fetch-progress":
					this.setCurrent(
						t("Fetching page {{page}}, {{count}} records", {
							page: event.pages.toString(),
							count: event.records.toString(),
						})
					);
					break;

				case "write-progress":
					this.total = event.total;
					this.done = event.done;
					this.renderCounter();
					this.setBarOnly(this.done);
					this.setCurrent(
						t("Writing notes {{done}}/{{total}}", {
							done: event.done.toString(),
							total: event.total.toString(),
						})
					);
					break;

				case "current-item":
					this.setCurrent(event.text);
					break;

				case "item-error":
					this.appendRow(event.text, true);
					break;

				case "finished":
					this.renderFinished(event);
					break;
			}
		} catch (error) {
			console.error("Fetch progress panel error:", error);
		}
	}

	/** 致命错误：面板保留，明细区展示红色行（不再自动收起）。 */
	fail(text: string): void {
		if (this.destroyed) return;
		this.settled = true;
		try {
			this.setIndeterminate(false);
			this.setCurrent(text);
			this.appendRow(text, true);
		} catch (error) {
			console.error("Fetch progress panel error:", error);
		}
	}

	/** 兜底：既没收到 finished 也没 fail 时销毁，避免幽灵面板。 */
	disposeIfPending(): void {
		if (this.destroyed || this.settled) return;
		this.destroy();
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		this.clearTimer();
		this.containerEl.remove();
	}

	private clearTimer(): void {
		if (this.dismissTimer !== null) {
			window.clearTimeout(this.dismissTimer);
			this.dismissTimer = null;
		}
	}

	private renderFinished(event: {
		created: number;
		updated: number;
		failed: number;
		skipped: number;
	}): void {
		this.settled = true;
		this.setIndeterminate(false);
		if (this.total > 0) {
			this.done = this.total;
			this.setBarOnly(this.total);
		}
		this.renderCounter();
		this.setCurrent(t("Fetch finished"));
		this.appendRow(
			t(
				"Created {{created}}, updated {{updated}}, failed {{failed}}, skipped {{skipped}}",
				{
					created: event.created.toString(),
					updated: event.updated.toString(),
					failed: event.failed.toString(),
					skipped: event.skipped.toString(),
				}
			),
			false
		);

		if (event.failed === 0 && event.skipped === 0) {
			this.dismissTimer = window.setTimeout(
				() => this.destroy(),
				FINISH_DISMISS_MS
			);
		}
	}

	private setIndeterminate(active: boolean): void {
		this.containerEl.toggleClass("ioto-fp-indeterminate", active);
	}

	private setCurrent(text: string): void {
		this.currentEl.setText(text);
	}

	private renderCounter(): void {
		const text = this.total > 0 ? `${this.done}/${this.total}` : "";
		this.counterEl.setText(text);
	}

	private appendRow(text: string, isError: boolean): void {
		if (this.detailRows >= MAX_DETAIL_ROWS) return;
		this.detailRows += 1;
		this.listEl.createDiv({
			cls: isError ? "ioto-fp-row ioto-fp-row--error" : "ioto-fp-row",
			text,
		});
	}

	private applyBar(value: number): void {
		const percent =
			this.total > 0 ? Math.round((value / this.total) * 100) : 0;
		this.barFillEl.style.width = `${percent}%`;
	}

	/** 只推进进度条；值取历史最大值，保证宽度不回退。 */
	private setBarOnly(value: number): void {
		if (value <= this.barValue) return;
		this.barValue = value;
		this.applyBar(value);
	}
}
