<img src="assets/cortex.svg" width="96" height="96" alt="Cortex logo">

# Cortex

Created by **Anish Gupta** · [hey@guptaanish.com.np](mailto:hey@guptaanish.com.np) · [guptaanish.com.np](https://guptaanish.com.np)

Cortex brings notes, PDFs, Word documents, images, audio, video and websites together on a local whiteboard. Click the Cortex logo to open About and find the active project folder. A development build also shows the source folder.

## Logo and application icons

The editable [SVG](assets/cortex.svg), [1024 px PNG](assets/cortex-1024.png), [Windows ICO](assets/cortex.ico) and [macOS ICNS](assets/cortex.icns) are in [assets](assets/). The PNGs have transparent corners and range from 16 to 1024 pixels. After changing the SVG, run `./scripts/export-icons.sh` with librsvg, ImageMagick and Python 3 installed.

After building, run `./scripts/install-linux.sh` to add Cortex to your Linux application menu. Run it again after moving this directory. Windows builds embed the icon in the executable. On macOS, run `./scripts/macos-app.sh` to create `target/release/Cortex.app` and its ZIP.

This folder is a standalone Rust project. Cargo embeds the HTML, CSS, JavaScript, icons, Markdown renderer and PDF viewer in the executable. No Node.js, npm or Electron installation is required. The desktop window uses the system webview through Wry and Tao.

## Build

Install stable Rust with Cargo and your platform's native development tools. Build on the destination OS with its native Rust toolchain. The first build needs network access for the crates in Cargo.lock.

- Arch Linux: install base-devel, pkgconf, gtk3, webkit2gtk-4.1 and xdotool. A working desktop portal is needed for file dialogs.
- Ubuntu 24.04: install build-essential, pkg-config, libgtk-3-dev, libwebkit2gtk-4.1-dev and libxdo-dev. Keep the matching runtime libraries installed.
- Windows: install Visual Studio Build Tools with Desktop development with C++, a Windows SDK, the MSVC Rust toolchain and the Edge WebView2 Runtime.
- macOS: install the Xcode command line tools and stable Rust. The application uses WKWebView.

From this directory run

    cargo test --locked
    cargo build --release --locked
    cargo run --release --locked

The executable is target/release/cortex or target/release/cortex.exe. On Linux or macOS, run ./target/release/cortex --smoke-test in a graphical session to exercise note creation, block menus and resizing, shortcuts, timed backup and restore, Markdown preview and database writes in an isolated temporary profile. Set CORTEX_TEST_PDF to a sample PDF path to include PDF rendering.

Use this directory as the repository root to enable the included GitHub Actions build matrix. It builds the app and runs unit tests and a desktop smoke test on three native runners. It does not sign, notarize or package installers. Extract all files in the source archive, including .github. Linux binaries depend on compatible system libraries. Mobile targets are outside this project.

## Project folder and offline work

Click the **Cortex logo → Open project folder**, or open **Settings → Backups & storage** in the sidebar. Cortex shows the active folder and database filename. All boards share one SQLite database. Sidebar groups are part of that database.

| System | New workspace | Existing Folio Rust workspace |
| --- | --- | --- |
| Linux | `~/.config/Cortex/cortex.sqlite` | `~/.config/FolioRust/folio.sqlite` |
| macOS | `~/Library/Application Support/Cortex/cortex.sqlite` | `~/Library/Application Support/FolioRust/folio.sqlite` |
| Windows | `%APPDATA%\Cortex\cortex.sqlite` | `%APPDATA%\FolioRust\folio.sqlite` |

Linux uses `$XDG_CONFIG_HOME` when set. Cortex continues to use an existing Folio Rust database and its single-instance lock. Close the previous app before starting Cortex. If the workspace is empty, Cortex can import the older `folio/folio.sqlite` database once.

Boards, notes, drawings, annotations and local attachments work offline. Websites, YouTube and cloud AI require a connection. New documents, images, recordings, notes and template imports are copied into the project’s `Attachments` folder. Each copy gets its own subfolder, so repeated filenames are safe. **Open imported files** reveals the copies. Existing PDF links from earlier versions still need their original files. Keep the live database in its original local folder.

## Importing files

Choose **Import files** at the bottom of the left toolbar, press **I**, or drop files onto the board. Select several files at once to make a separate card for each. The board loads local previews as they become visible. Right-click an imported card and choose **Save original as…** to copy its unchanged attachment.

| Format | How to work with it |
| --- | --- |
| PDF | Read, annotate and resume at the saved page. |
| DOCX | Read headings, paragraphs, lists, tables and embedded raster images. The preview simplifies Word layout and does not edit the original. |
| PNG, JPEG, GIF, WebP, BMP, AVIF | View and zoom images. |
| Markdown (.md, .markdown) | Edit the note or toggle the formatted preview. An initial top-level heading becomes the card title. |
| Plain text (.txt) | Edit UTF-8 text without Markdown formatting. Use **Shift+N** or the **T** tool for a new plain text field. |
| MP4, M4V, MOV, WebM, OGV | Play and seek through local video. |
| MP3, WAV, M4A, AAC, OGG, OGA, Opus, FLAC | Listen with the audio player. |

Expand a note to copy or export current edits as Markdown or plain text. Cortex stores edits in the workspace, keeping the imported file unchanged. Document and media cards have separate Markdown notes.

Local players stream from the project copy through a temporary address on this computer. Playback and image decoding depend on the system webview and installed codecs. Linux uses GStreamer with WebKitGTK. If a format cannot play, save the original and use a compatible local player. Word previews read up to 16 MiB of document XML and 24 MiB of embedded images. Use the original document to see advanced formatting.

## Settings and keyboard shortcuts

Open **Settings** at the bottom of the sidebar. **General** includes Dark theme and the backup interval. Enter 1–86,400 seconds and click **Apply**. The default is four seconds. Local edits save as you work. The interval controls when Cortex checks for changes to back up locally and on Drive, if enabled.

**Activity log** shows the latest 300 events on this device, including block creation and changes, local saves, snapshots, uploads, downloads and errors. Filter by category or clear the log. Click the sidebar save status to go straight to the log. Preferences for automatic uploads, timing and the activity log stay on this computer.

Open **Shortcuts** to search the full keyboard reference by action or key. Use Cmd in place of Ctrl on macOS. Click a block to target it. Press Esc to leave text editing before using single-letter or arrow shortcuts.

| Action | Shortcut |
| --- | --- |
| Settings / shortcut reference | Ctrl+, / Ctrl+/ |
| Backups / activity log | Ctrl+Shift+B / Ctrl+Shift+L |
| Save and back up now | Ctrl+S |
| Create local ZIP | Ctrl+Shift+S |
| New Markdown / plain text / clone | N / Shift+N / Ctrl+D |
| Import files / play or pause local media | I / Q |
| Board display / minimap / focus | G / Shift+M / Shift+F |
| Side panel / popup / new tab | Alt+Enter / Ctrl+Enter / Ctrl+Shift+Enter |
| Rename / tags / move to another board | Shift+R / Shift+T / Shift+V |
| Custom size / reset size | Shift+Z / Shift+0 |
| Collapse or expand / edit / open full view | F / F2 / Enter |
| Move / resize | Arrow keys / Ctrl+Arrow keys |
| Block menu / delete | Shift+F10 / Delete |
| Undo / redo | Ctrl+Z / Ctrl+Shift+Z |

## Backups and restore

Open **Settings → Backups & storage** to manage the whole workspace.

- **Local backups** keep the ten latest changed `Auto-*.json` snapshots beside the database in `Backups`. Cortex also checks for changes on close. **Export JSON** lets you save a copy elsewhere. JSON snapshots contain notes, file references and PDF annotations. They depend on the linked files.
- **Portable backup** creates a dated ZIP with the workspace, the original files linked to cards and imported templates. Choose the local backups folder, another folder or Google Drive. Check the result for skipped files. Manual ZIPs and pre-restore copies stay until you remove them. Timestamps in filenames are UTC.
- **Restore** accepts a trusted Cortex ZIP or JSON. Confirm the selected file to replace all boards. Before replacing them, Cortex saves the current workspace as `Before-restore-*.json`. Restored files go under `Documents` beside the database. Cortex remaps file links and PDF annotations, clears undo history and leaves pending uploads intact. If automatic Drive backup is on, the restored workspace will become the latest backup.

Backups are unencrypted. They can include notes, private files and file paths. Websites and YouTube videos remain links. Local videos and audio are included in portable backups. Keep a copy on another device or Drive to protect against disk loss.

### Google Drive on Linux, macOS and Windows

1. [Install rclone](https://rclone.org/install/) so Cortex can find it on your PATH. On macOS Cortex also checks the usual Homebrew locations. If you already have a Google Drive connection in rclone, skip setup.
2. Run `rclone config` in a terminal, create a [Google Drive connection](https://rclone.org/drive/) with write access and complete sign-in in your browser. Use a recent rclone version that supports [listing connections as JSON](https://rclone.org/commands/rclone_listremotes/). The connection must be usable without a password prompt. Cortex uses the configured connection and does not store your Drive token.
3. Choose **Settings → Backups & storage → Google Drive**, then select a connection. **Back up to Drive** creates one dated ZIP locally and uploads it to **Cortex Backups** on that Drive. If offline, keep the local ZIP until the transfer finishes. Cortex retries queued ZIPs on startup, on reconnect and once a minute while open.
4. Optionally choose **Enable automatic uploads**. At the chosen interval, Cortex updates one `Cortex-Latest-…json` file per device when there are changes. It uploads a dated ZIP when linked files change and reuses that ZIP for later text edits. Keep the associated ZIP on Drive. While offline, the latest local edits stay pending for retry. A transfer already in progress can finish after you turn automatic uploads off.
5. To recover a backup, select **Download from Drive** and choose a file. For a latest JSON with attachments, Cortex downloads the referenced ZIP too and combines the files and latest edits into one local ZIP. Use **Restore** to open that download. Downloads never replace active boards automatically.

## Navigating the board

- Use the wheel over the board to zoom at the pointer. Use + or − to zoom around the center. Click the percentage or press 0 for 100%. Fit or 1 frames the board. Keyboard shortcuts are inactive while typing.
- Drag the header grip with the left mouse button to move a block. Drag the bottom grip vertically to adjust its height. Use the chevron or F to collapse and reopen one block without losing its contents or expanded size.
- Right-click a block to rename, fold, resize, recolor, connect, tag, move, clone or delete it. Choose a side panel, popup or in-app tab to read it. Return with Esc. Tabs stay available in the board header for this session. Use the frame or title around an embedded website or video. Shift-right-click leaves the system menu available. A clone gets an independent note and keeps its file reference. PDF marks remain shared for the same file.
- Open **Board display** beside the zoom controls or press **G**. Toggle the dotted grid, snap, alignment guides, folded titles, tags, incoming links, large titles and minimap. Click an incoming-link count to jump to a source card. Focus mode dims unrelated cards when you select a card. Adjust the dimming and arrow width with the sliders.
- Drag the viewport in the minimap or click outside its blue rectangle to navigate. Drag the background to pan. Hold Space while dragging to pan over a card, or use the middle mouse button. Shift and the wheel move sideways.
- Drag a blue edge dot to another card. You can also click the link icon and then click the other card. The Connect tool stays active for multiple pairs until you press Escape or choose another tool.
- Click an arrow and choose Remove connection or press Delete. Connecting the same pair again also removes its arrow.
- The white theme is the default. Switch themes under Settings → General. Cortex remembers the choice locally.

## Working with boards and groups

- In Whiteboards, the folder button adds a group. Use the dots beside a group to add boards or subgroups. The dots also open rename, move, ungroup and delete commands. Move to Whiteboards to return to the root.
- Double-click blank space to add a card. Shift-click cards or use the selection tool, then choose Group or press Ctrl/Cmd+G. To make a parent group, select a group label and another group or card. Drag the label to move all descendants. The dots on a group let you move it under a different group.
- Ungroup keeps the contents. Delete removes the selected items, including descendants. The undo button can recover them during the current session. Keep exports for longer-term backups.
- Use the book button for Markdown preview. Expand a note for split editing and .md export. The notebook button on media cards opens the same editor. Import example-plugin.json under Plugins to add a reusable template.

## Drag and drop

Drag a sidebar row onto the middle of a folder to nest it. Drop above or below a row to reorder it, or drop on the Whiteboards heading to return to the top level. Drag a card by its grip onto another board in the sidebar to move it. This removes its connections on the previous board. Undo restores them. Drop supported files onto the canvas to add cards. Cortex uses the workspace copy for new imports.

## Drawing and PDF markup

Select the pencil on the board to reveal the tools. Choose pencil, translucent highlighter or stroke eraser. Color, width and opacity are independent for each brush. Click a color preset or the color picker, and raise opacity to darken ink. The eraser removes whole strokes, including older board drawings. Use the pointer to pan again.

Each open PDF has its own annotation toolbar. Switch back to the pointer to read and scroll. Type a page number and press Enter, or use the arrows. The viewer remembers page, zoom and vertical position. Marks are stored by file path and page in Cortex's SQLite workspace. The original PDF stays unchanged. Annotations are part of the JSON workspace export. The PDF annotation undo and redo controls apply to the current page until you leave it.

## Study mode

The full-screen icon on a document, image, website, audio or video card opens the resource alongside its own Markdown notes. Use the layout button to move notes below the resource. Hide notes for a larger view. Click Board or press Escape while the board has focus to return. If a site has keyboard focus, use the Board button.

Website cards keep the address, title and description locally. Adding a link fetches a bounded HTML summary. Use the refresh icon on an older link to fetch its metadata. Opening the reader creates one native webview. Closing it releases the webview.

PDF cards show a cached image of page one. Cortex renders the current page when you open a reader. It uses Poppler when available and includes PDF.js with range reads as a fallback. Closing the reader cancels rendering and releases the page canvas and worker. DOCX readers save zoom and scroll position and release their document content on close.

Open **Settings → Backups & storage → Workspace files** for attachment paths, sizes, missing-file status, board names and reading progress. Use **Go to card** to locate an attachment on its board. PDF annotations and reading progress travel with the workspace backup. Thumbnails regenerate on the destination device.

YouTube requires internet access. A one-use loopback page hosts the single-video iframe player, with no playlist or feed. It switches to a local replay button on the end event. YouTube controls in-player suggestions, end cards and embedding restrictions. For errors 101 and 150, the owner prohibits embedded playback. Choose Open on YouTube to view the video in your browser and keep the notes in Cortex.

Ask board sends card titles and note text only when you submit a question. The right-click **Ask AI about note** command limits the question to that card’s title and note. It excludes attachment contents. Choose Ollama with an installed local model or enter an OpenAI key for the session. Review the answer before inserting it.

## Optional test inputs

To test local attachments, set CORTEX_TEST_DOCX to a Word document, CORTEX_TEST_MOVIE to a local video and CORTEX_TEST_AUDIO to an audio file. The smoke test imports copies into an isolated temporary profile and checks muted playback.

Set CORTEX_TEST_SITE to a public URL with a document title, CORTEX_TEST_VIDEO to a YouTube ID or CORTEX_TEST_PDF to a local PDF path before running with --smoke-test. These options load the chosen resources. The video test requests muted playback and checks that the player clock advances. Choose a public test clip that permits embedding. CORTEX_SHOTS can point at an existing directory on Linux to capture the test UI. Do not use your personal workspace as a test directory.
