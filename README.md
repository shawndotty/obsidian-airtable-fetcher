[简体中文](README_zh-cn.md)

# Obsidian Airtable Fetcher

Obsidian Airtable Fetcher is a plugin for [Obsidian](https://obsidian.md) that allows you to connect to your [Airtable](https://airtable.com/) bases, fetch data, and seamlessly create or update notes within your vault. It's a helpful tool for syncing content like project tasks, CRM contacts, research data, or any structured information you manage in Airtable.

## Features

- **Multiple Fetch Sources**: Configure connections to different Airtable bases, tables, or views.
- **Command Palette Integration**: Each fetch source gets its own command for quick and easy data fetching, which also allows you to assign custom hotkeys.
- **Smart Syncing**: Choose to fetch all notes or only those updated within a specific timeframe (e.g., last day, week, month).
- **Flexible Note Organization**: Automatically save notes to designated folders and even create subfolders based on your Airtable data.
- **Easy Configuration**: A user-friendly settings interface to add, edit, delete, and manage your fetch sources.
- **Import/Export**: Easily back up, share, and import fetch source configurations in JSON format.
- **Multi-language Support**: Available in English, Simplified Chinese, and Traditional Chinese.
- **Attachment Record Restore (new IOTO Fetch capability)**: Restore attachments stored in Airtable (including large files split into numbered parts) into your vault as real binary files, with size/hash verification. Disabled by default, so existing fetch sources behave exactly as before.

## How It Works

The plugin operates based on "Fetch Sources". Each source is a saved configuration that points to a specific Airtable view. When you trigger a fetch, the plugin connects to the Airtable API, retrieves records from your specified view, and then creates or updates `.md` files in your Obsidian vault.

### Required Airtable Table Structure

To use this plugin, your Airtable table must contain a few specific fields. The plugin looks for these fields by name to correctly create the notes.

| Field Name  | Field Type                   | Required | Description                                                                                                                            |
| :---------- | :--------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Title`     | Single line text             | **Yes**  | The value in this field will become the filename and title of your Obsidian note.                                                                      |
| `MD`        | Long text                    | **Yes**  | The content for your Obsidian note. You can enable Markdown formatting for this field within Airtable.                                                 |
| `SubFolder` | Single line text or Single Select | No       | (Optional) If you want to organize notes into subfolders, specify the subfolder path here (e.g., `Project A/Tasks`).                                    |
| `Extension` | Single line text or Single Select | No       | (Optional) The file extension for the note (e.g., `txt`, `css`, `js`). Defaults to `md` if not provided.                                           |
| `UpdatedIn` | Formula (Number)             | **Yes**  | A formula that calculates the number of days since the record was last modified. This is crucial for the "smart sync" feature. See formula below. |

**`UpdatedIn` Field Formula:**

You must create a formula field named `UpdatedIn` and use the following Airtable formula. This allows the plugin to fetch only the records that have changed recently.

```
DATETIME_DIFF(TODAY(), LAST_MODIFIED_TIME(), 'days')
```

## Attachment Records (New IOTO Fetch Capability)

The plugin can now restore **attachment records** from Airtable into your vault — not just Markdown notes. This is the same capability as the latest IOTO fetch scripts, adapted for this plugin's user-defined fetch sources. It handles single attachments as well as large files that Airtable stores as numbered parts (e.g. `photo.part01-03.jpg`, `photo.part02-03.jpg`, `photo.part03-03.jpg`): the parts are downloaded, sorted by number, merged, and verified before anything is written.

### What is new

- **Real binary files**: attachments are saved with their original extension (images, PDFs, archives, etc.). Files under `.obsidian/...` are written as binary via the vault adapter, so they are not corrupted.
- **Chunked attachment restore**: parts named `*.partNN-MM.ext` are grouped and merged in numeric order. If any part is missing, only the downloaded parts are saved and a notice warns you — an incomplete file is **never** assembled.
- **Integrity check**: after merging, the byte size and short hash stored in the record are checked against the result. If they do not match, nothing is written.
- **Expired URL handling**: Airtable signed URLs expire. If a download fails with 403, the plugin refreshes the URL from the record and retries once.
- **No scaffold changes for existing sources**: this feature is **off by default**. Sources without `attachmentSync` keep the original four-column fetch (`Title / MD / SubFolder / UpdatedIn`) and the `{UpdatedIn} <= n` formula.
- **Import/Export safe**: the `attachmentSync` settings travel with a fetch source when you copy, export, or import source configurations.

### Airtable fields used by attachment records

When attachment sync is enabled, the plugin reads the fields listed below. The three fields `AttachmentChunks`, `AttachmentSize` and `AttachmentHash` keep their English names in every language preset.

| Field name | Field type | Required | Description |
| :--------- | :--------- | :------- | :---------- |
| `Title` (or preset equivalent) | Single line text | **Yes** | Becomes the restored file's name. |
| `Attachment` (or preset equivalent) | Attachment | **Yes** | The attachment cell holding the file or its parts. |
| `AttachmentChunks` | Number | **Yes** | Total number of parts. |
| `AttachmentSize` | Number | **Yes** | Byte size of the complete file, used for verification. |
| `AttachmentHash` | Single line text | **Yes** | Short hash of the complete file, used for verification. |
| `Folder` / `SubFolder` / `Extension` | Text or Single Select | No | `Folder` (full vault path) takes priority over `SubFolder`, which takes priority over the source's target path. `Extension` sets the file extension; if missing it is inferred from the first attachment name. |

Three column-name presets are available, and any individual name can be overridden:

| Preset | Title | Folder | Extension | Attachment | Updated time |
| :----- | :---- | :----- | :-------- | :--------- | :----------- |
| `IOTO-英文` | `Title` | `Folder` | `Extension` | `Attachment` | `UpdatedTime` |
| `IOTO-简中` | `标题` | `路径` | `扩展名` | `附件` | `更新时间` |
| `IOTO-繁中` | `標題` | `路徑` | `擴展名` | `附件` | `更新時間` |

The note-content column (`MD`) and `SubFolder` keep their current names in every preset. Names coming from Airtable are sanitized before being used as folders: `..`, absolute paths and drive letters are rejected.

### How to enable it

There is **no settings-page toggle yet**. The configuration lives on the fetch source object in the plugin data file. With Obsidian closed, open your vault's `.obsidian/plugins/obsidian-airtable-fetcher/data.json`, find the source you want to upgrade and add an `attachmentSync` object to it:

```json
{
  "name": "Project Tracker",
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

Use the preset that matches your table's column names, or override individual names, for example `"fieldNames": { "preset": "IOTO-简中", "attachment": "我的附件" }`. Other optional keys: `attachmentField` (defaults to the mapped attachment column), `skipDownload: true` (skip the download entirely — no files are restored) and `extensions` (reserved; download filtering is not applied).

Save the file, reopen Obsidian (or reload the plugin), then run the source's usual `Fetch <source name>` command. Attachment records are restored instead of being written as `.md` notes; records without attachments, or with the `md` extension, still follow the original note path.

Notes:

- When `enabled: true`, the plugin skips the `UpdatedIn` date formula for that source (it does not apply to attachment tables) and instead fetches the configured columns.
- Before fetching, the plugin checks the table's column names via Airtable's meta endpoint. If the token lacks `schema.bases:read` (or the endpoint fails), the check is skipped; if columns are found but required ones are missing, the whole source is skipped with a notice.
- This is the download/restore half only — there is no upload entry point. The capability is currently pre-released as code with unit-test coverage; real end-to-end verification on a table that actually contains attachment columns is still pending.

## Getting Started

Follow these steps to set up your first connection between Obsidian and Airtable.

### Step 1: Install the Plugin

It's recommended to install this plugin using the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin.

### Step 2: Get Your Airtable Information

1.  **Airtable URL**:
    - Open your Airtable base and navigate to the specific **View** you want to fetch data from.
    - Copy the entire URL from your browser's address bar. It should look something like this: `https://airtable.com/appXXXXXXXXXXXXXX/tblXXXXXXXXXXXXXX/viwXXXXXXXXXXXXXX`

2.  **Airtable API Key (Personal Access Token)**:
    - Go to your Airtable [Developer Hub](https://airtable.com/create/tokens).
    - Click **+ Create new token**.
    - Give your token a name (e.g., "Obsidian Fetcher").
    - For **Scopes**, you must add `data.records:read`.
    - For **Access**, select the base(s) you want to grant access to.
    - Click **Create token** and copy the generated token key.

### Step 3: Configure a Fetch Source

1.  Open Obsidian **Settings**.
2.  Go to **Community Plugins** > **Airtable Fetcher**.
3.  Click **+ Add New Fetch Source**. A card will appear for you to edit. Click the **Pencil Icon** to open the edit modal.
4.  Fill in the details:
    - **Fetch Source Name**: A descriptive name for this connection (e.g., "Project Tracker"). This name will appear in the command palette.
    - **Fetch Source URL**: Paste the Airtable view URL you copied earlier.
    - **API Key**: Paste your Airtable Personal Access Token.
    - **Target Path**: Specify the folder in your vault where the notes should be saved (e.g., `data/projects`). The plugin will create this folder if it doesn't exist.
5.  Click **Save**.

## Usage

### Fetching Data

1.  Open the **Command Palette** ( `Ctrl+P` or `Cmd+P`).
2.  Type `Fetch` followed by the name of your source (e.g., `Fetch Project Tracker`).
3.  Select the command from the list.
4.  A new dialog will appear asking you to select a time frame. You can choose to fetch all notes or only notes updated recently.
5.  The plugin will fetch the data from Airtable and create/update the notes in your specified target path. You will see notices indicating the progress.

### Managing Fetch Sources

The settings page provides a card-based view of all your fetch sources.

- **Edit**: Click the **pencil icon** to modify a source's details.
- **Delete**: Click the **trash can icon** to remove a source.
- **Copy**: Click the **copy icon** to copy a single source's configuration (in JSON format) to your clipboard. This is useful for duplicating a source.
- **Export/Import**:
    - **Export**: Use the **Export All Fetch Sources** button to copy the configurations for all sources marked with the "Export" toggle.
    - **Import**: Use the **Import New Fetch Sources** button to paste a JSON configuration and add one or more sources in bulk.
