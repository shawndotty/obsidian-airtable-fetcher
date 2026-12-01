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

### 表格字段（可自定义列名）

插件读取一组统一的字段。默认即下表英文列名；**不修改列名时行为与以前完全一致**。其中 4 项（标注「附件相关」）仅在开启附件下载时才读取。

| 字段键 | 默认值 | 是否必须 | 描述 |
| :----- | :----- | :------- | :--- |
| `title` | `Title` | **是** | 笔记 / 还原后文件的文件名。 |
| `content` | `MD` | 否 | 笔记正文。 |
| `subFolder` | `SubFolder` | 否 | 抓取源目标路径下的子目录。 |
| `extension` | `Extension` | 否 | 文件扩展名；缺失时从第一个附件名反推。 |
| `attachment` | `Attachment` | **是** | *附件相关*：存放文件或各分片的附件单元格。 |
| `chunks` | `AttachmentChunks` | **是** | *附件相关*：总分片数。 |
| `size` | `AttachmentSize` | **是** | *附件相关*：完整文件的字节数，用于校验。 |
| `hash` | `AttachmentHash` | **是** | *附件相关*：完整文件的短哈希，用于校验。 |
| `updatedIn` | `UpdatedIn` | 否 | 日期筛选列（未开附件同步时使用）。 |

要使用自己的列名，在抓取源的编辑模态框展开「字段名」即可逐项修改；留空表示使用该字段的默认值。来自 Airtable 的子目录名会先做边界校验：`..`、绝对路径和盘符都会被拒绝并提示。缺少必需列的源会被整源跳过，并在提示中列出缺失的列名。

### 如何启用

在插件设置页找到对应抓取源，点击卡片上的编辑（铅笔）按钮，在「附件下载」分区打开「启用附件下载」开关即可，**无需手改 `data.json`**。关闭该开关即恢复原来的笔记生成逻辑；开启源卡片上会出现附件同步徽标，点击可重新打开该源的编辑框。

配置写在对应抓取源对象上。`fieldNames` 是可选项（顶层，与 `attachmentSync` 平级）——省略 or 只写部分键的，其余走默认列名：

```json
{
  "name": "项目跟踪器",
  "url": "https://airtable.com/appXXXXXXXXXXXXXX/tblXXXXXXXXXXXXXX/viwXXXXXXXXXXXXXX",
  "apiKey": "patXXXXXXXXXXXXXX",
  "path": "data/projects",
  "willExport": true,
  "id": "fetch-source-1234567890123-1234",
  "attachmentSync": {
    "enabled": true
  },
  "fieldNames": {
    "title": "标题",
    "attachment": "附件",
    "chunks": "分片数",
    "size": "字节数",
    "hash": "哈希"
  }
}
```

高级可选项：`skipDownload: true`（完全跳过下载，不还原文件；在设置页「高级」折叠中）。`extensions` 是预留字段，下载侧不做扩展名过滤，也不在设置页暴露。

照常运行该源的 `Fetch <源名称>` 命令即可：附件记录会被还原成文件，而不是写成 `.md` 笔记；没有附件、或扩展名为 `md` 的记录仍走原来的笔记逻辑。

注意：

-   `enabled: true` 时该源固定抓取上面的英文列，并跳过 `UpdatedIn` 日期公式（附件表不适用）。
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
