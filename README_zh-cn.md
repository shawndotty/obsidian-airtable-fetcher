[English](README.md)

# Obsidian Airtable Fetcher (Airtable 数据抓取插件)

Obsidian Airtable Fetcher 是一款功能简单的 [Obsidian](https://obsidian.md) 插件，它允许您连接到您的 [Airtable](https://airtable.com/) 数据库 (base)，抓取数据，并无缝地在您的 Obsidian 仓库 (vault) 中创建或更新笔记。对于同步项目任务、CRM 联系人、研究数据或您在 Airtable 中管理的任何结构化信息，它都能成为你的有力助手。

## 功能特性

-   **多重抓取源**: 可配置连接到不同的 Airtable 数据基地、表格或视图。
-   **命令面板集成**: 每个抓取源都有自己的命令，方便快速抓取数据，也方便你为它们配置单独的快捷键。
-   **智能同步**: 可选择抓取所有笔记，或仅抓取在特定时间范围内（如最近一天、一周、一月）更新过的笔记。
-   **灵活的笔记组织**: 自动将笔记保存到指定文件夹，也可以根据您的 Airtable 数据创建子文件夹。
-   **简易配置**: 用户友好的设置界面，用于添加、编辑、删除和管理您的抓取源。
-   **导入/导出**: 以 JSON 格式轻松备份、分享和导入抓取源配置。
-   **多语言支持**: 提供英语、简体中文和繁体中文版本。
-   **附件记录还原（新版 IOTO Fetch 能力）**: 可把 Airtable 中的附件（包括被拆成多个编号分片的大文件）还原为仓库里真正的二进制文件，并在合并后做大小/哈希校验。默认关闭，已有抓取源的行为完全不变。

## 工作原理

该插件基于“抓取源”(Fetch Sources) 工作。每个源都是一个已保存的配置，指向一个特定的 Airtable 视图。当您触发抓取时，插件会连接到 Airtable API，从您指定的视图中检索记录，然后在您的 Obsidian 仓库中创建或更新 `.md` 文件。

### Airtable 表格结构要求

要使用此插件，您的 Airtable 表格必须包含几个特定字段。插件会按名称查找这些字段以正确创建笔记。

| 字段名称    | 字段类型                                           | 是否必须 | 描述                                                                                      |
| :---------- | :------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------- |
| `Title`     | 单行文本 (Single line text)                        | **是**   | 此字段中的值将成为您的 Obsidian 笔记的文件名和标题。                                      |
| `MD`        | 长文本 (Long text)                                 | **是**   | 您的 Obsidian 笔记内容。您可以在 Airtable 中为此字段启用 Markdown 格式。                  |
| `SubFolder` | 单行文本或单选 (Single line text or Single Select) | 否       | (可选) 如果您想将笔记整理到子文件夹中，请在此处指定子文件夹路径 (例如 `项目 A/任务`)。    |
| `Extension` | 单行文本或单选 (Single line text or Single Select) | 否       | (可选) 笔记的文件扩展名 (例如 `txt`, `css`, `js`)。如果未提供，则默认为 `md`。            |
| `UpdatedIn` | 公式 (数字) (Formula (Number))                     | **是**   | 一个计算记录自上次修改以来天数的公式。这对于“智能同步”功能至-至关重要。请参阅下面的公式。 |

**`UpdatedIn` 字段公式:**

您必须创建一个名为 `UpdatedIn` 的公式字段，你可以使用以下 Airtable 公式。这使得插件能够仅抓取最近更改过的记录。

```
DATETIME_DIFF(TODAY(), LAST_MODIFIED_TIME(), 'days')
```

## 附件记录还原（新版 IOTO Fetch 能力）

插件现在不只能生成 Markdown 笔记，还可以把 Airtable 中的**附件记录**还原到仓库里。能力来自最新的 IOTO 获取脚本，并按本插件「用户自定义抓取源」的方式做了适配：既能处理单个附件，也能处理 Airtable 自动拆分的分片大文件（例如 `photo.part01-03.jpg`、`photo.part02-03.jpg`、`photo.part03-03.jpg`）——下载后按序号排序、合并、校验通过才写盘。

### 新改进

-   **真正的二进制文件**：附件按原始扩展名保存（图片、PDF、压缩包等）。落在 `.obsidian/...` 下的路径会通过 vault adapter 以二进制方式写入，不会写坏。
-   **分片还原**：文件名形如 `*.partNN-MM.ext` 的附件会被归为一组并按序号合并。若缺任一分片，只把已下载的分片原样落盘并发出提醒，**绝不拼出半成品**。
-   **完整性校验**：合并后会用记录中保存的字节数与短哈希核对结果；不一致则完全不写入。
-   **签名 URL 过期重试**：Airtable 的附件 URL 会过期。下载返回 403 时，插件会按记录 ID 刷新 URL 后重试一次。
-   **老源零变化**：该功能**默认关闭**。未配置 `attachmentSync` 的抓取源仍按原来的四列（`Title / MD / SubFolder / UpdatedIn`）取数并生成 `{UpdatedIn} <= n` 公式。
-   **导入导出不丢配置**：复制、导出、导入抓取源配置时，`attachmentSync` 设置会随源一起带走。

### 附件记录用到的表格字段

开启附件同步后，插件会读取以下字段。其中 `AttachmentChunks`、`AttachmentSize`、`AttachmentHash` 三列在所有语言预设中都固定使用英文名。

| 字段名称 | 字段类型 | 是否必须 | 描述 |
| :------- | :------- | :------- | :--- |
| `Title`（或对应预设列名） | 单行文本 | **是** | 作为还原后文件的文件名。 |
| `Attachment`（或对应预设列名） | 附件 (Attachment) | **是** | 存放文件或各分片的附件单元格。 |
| `AttachmentChunks` | 数字 (Number) | **是** | 总分片数。 |
| `AttachmentSize` | 数字 (Number) | **是** | 完整文件的字节数，用于校验。 |
| `AttachmentHash` | 单行文本 | **是** | 完整文件的短哈希，用于校验。 |
| `Folder` / `SubFolder` / `Extension` | 文本或单选 | 否 | 目录优先级：`Folder`（仓库完整路径） > `SubFolder` > 抓取源的目标路径。`Extension` 指定扩展名；缺失时从第一个附件名反推。 |

提供三套列名预设，也可以逐项覆盖任意列名：

| 预设 | 标题 | 路径 | 扩展名 | 附件 | 更新时间 |
| :--- | :--- | :--- | :----- | :--- | :------- |
| `IOTO-英文` | `Title` | `Folder` | `Extension` | `Attachment` | `UpdatedTime` |
| `IOTO-简中` | `标题` | `路径` | `扩展名` | `附件` | `更新时间` |
| `IOTO-繁中` | `標題` | `路徑` | `擴展名` | `附件` | `更新時間` |

笔记正文列（`MD`）与 `SubFolder` 在三套预设中都保持现有名称。来自 Airtable 的目录名会先做边界校验：`..`、绝对路径和盘符都会被拒绝。

### 如何启用

目前**设置界面里还没有开关**。配置写在插件数据文件中对应抓取源的对象上。关闭 Obsidian，打开仓库的 `.obsidian/plugins/obsidian-airtable-fetcher/data.json`，找到要升级的抓取源，给它加上 `attachmentSync` 对象：

```json
{
  "name": "项目跟踪器",
  "url": "https://airtable.com/appXXXXXXXXXXXXXX/tblXXXXXXXXXXXXXX/viwXXXXXXXXXXXXXX",
  "apiKey": "patXXXXXXXXXXXXXX",
  "path": "data/projects",
  "willExport": true,
  "id": "fetch-source-1234567890123-1234",
  "attachmentSync": {
    "enabled": true,
    "fieldNames": { "preset": "IOTO-简中" }
  }
}
```

请按表格实际列名选择预设，也可以逐项覆盖，例如 `"fieldNames": { "preset": "IOTO-简中", "attachment": "我的附件" }`。其他可选项：`attachmentField`（默认取映射后的附件列）、`skipDownload: true`（完全跳过下载，不还原文件）、`extensions`（预留字段，下载侧不做扩展名过滤）。

保存文件后重新打开 Obsidian（或重载插件），照常运行该源的 `Fetch <源名称>` 命令即可：附件记录会被还原成文件，而不是写成 `.md` 笔记；没有附件、或扩展名为 `md` 的记录仍走原来的笔记逻辑。

注意：

-   `enabled: true` 时该源会跳过 `UpdatedIn` 日期公式（附件表不适用），改为抓取上面配置的列。
-   取数前插件会通过 Airtable meta 端点预检列名。若令牌没有 `schema.bases:read` 权限（或端点请求失败），预检会被跳过；若能取到列但缺少必需列，则整源跳过并给出提示。
-   本次只提供下载/还原能力，**没有上传入口**。该能力目前处于「代码预埋 + 单测覆盖」阶段，尚需在真正含附件列的表上做端到端真机验证。

##快速入门

请按照以下步骤设置您在 Obsidian 和 Airtable 之间的第一个连接。

### 步骤 1: 安装插件

建议使用 Brat 插件安装本插件。

### 步骤 2: 获取您的 Airtable 信息

1.  **Airtable 网址 (URL)**:

    -   打开您的 Airtable 数据库，并导航到您想要从中抓取数据的特定 **视图 (View)**。
    -   从浏览器的地址栏中复制完整的 URL。它看起来应该像这样：`https://airtable.com/appXXXXXXXXXXXXXX/tblXXXXXXXXXXXXXX/viwXXXXXXXXXXXXXX`

2.  **Airtable API 密钥 (Personal Access Token)**:
    -   前往您的 Airtable [开发者中心 (Developer Hub)](https://airtable.com/create/tokens)。
    -   点击 **+ Create new token**。
    -   为您的令牌命名 (例如 "Obsidian Fetcher")。
    -   对于 **Scopes** (范围)，您必须添加 `data.records:read`。
    -   对于 **Access** (访问权限)，选择您要授权访问的数据库。
    -   点击 **Create token** 并复制生成的令牌密钥。

### 步骤 3: 配置抓取源

1.  打开 Obsidian **设置 (Settings)**。
2.  前往 **Community Plugins** > **Airtable Fetcher**。
3.  点击 **+ 添加新数据源**。将出现一个卡片供您编辑。点击 **铅笔图标** 打开编辑模式。
4.  填写详细信息：
    -   **数据源名称**: 此连接的描述性名称 (例如 "项目跟踪器")。此名称将显示在命令面板中。
    -   **数据源 URL**: 粘贴您之前复制的 Airtable 视图 URL。
    -   **API 密钥**: 粘贴您的 Airtable 个人访问令牌。
    -   **目标路径**: 指定笔记应保存在您仓库中的哪个文件夹 (例如 `Data/projects`)。如果该文件夹不存在，插件将创建它。
5.  点击 **确定**。

## 使用方法

### 抓取数据

1.  打开 **命令面板 (Command Palette)** ( `Ctrl+P` 或 `Cmd+P`)。
2.  输入 `Airtable Fetch`，后跟您的源名称 (例如 `Fetch Project Tracker`)。
3.  从列表中选择命令。
4.  将出现一个新对话框，要求您选择一个时间范围。您可以选择抓取所有笔记或仅抓取最近更新的笔记。
5.  插件将从 Airtable 抓取数据，并在您指定的目标路径中创建/更新笔记。您将看到指示进度的通知。

### 管理抓取源

设置页面以卡片视图的形式提供了您所有的抓取源。

-   **编辑**: 点击 **铅笔图标** 修改源的详细信息。
-   **删除**: 点击 **垃圾桶图标** 删除一个源。
-   **复制**: 点击 **复制图标** 将单个源的配置 (以 JSON 格式) 复制到剪贴板。这对于复制一个源很有用。
-   **导出/导入**:
    -   **导出**: 使用 **导出所有数据源** 按钮复制所有标记为 "Export" 的源的配置。
    -   **导入**: 使用 **导入新数据源** 按钮粘贴 JSON 配置，以批量添加一个或多个源。
