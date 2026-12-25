// The live database never resides on Drive. Only finished, immutable archives
// are uploaded. Pending transfers stay in SQLite across restarts.
use crate::{Result, V, json, read};
use rusqlite::{Connection, OpenFlags, params};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, Read, Seek, Write},
    path::Path,
    process::{Command, Stdio},
};
use tempfile::NamedTempFile;
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

fn stamp() -> String {
    let now = time::OffsetDateTime::now_utc();
    format!(
        "{}-{:02}{:02}{:02}Z-{}",
        now.date(),
        now.hour(),
        now.minute(),
        now.second(),
        &uuid::Uuid::new_v4().simple().to_string()[..10]
    )
}

fn publish(tmp: NamedTempFile, dest: &Path) -> Result<()> {
    tmp.as_file().sync_all()?;
    tmp.persist_noclobber(dest)?;
    Ok(())
}

fn automatic_name(name: &str) -> bool {
    const FORMAT: &[u8] = b"Auto-####-##-##-######Z-xxxxxxxxxx.json";
    name.len() == FORMAT.len()
        && name.bytes().zip(FORMAT).all(|(c, symbol)| match symbol {
            b'#' => c.is_ascii_digit(),
            b'x' => c.is_ascii_hexdigit(),
            other => c == *other,
        })
}

// Rotate only our own automatic snapshots. Manual and pre-restore copies stay.
fn snapshot(dir: &Path, data: &str, recovery: bool) -> Result<bool> {
    let prefix = if recovery { "Before-restore" } else { "Auto" };
    let mut old = Vec::new();
    if !recovery {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if automatic_name(&name) && entry.file_type()?.is_file() {
                old.push(entry.path());
            }
        }
        old.sort();
        if let Some(last) = old.last()
            && fs::read(last).is_ok_and(|bytes| bytes == data.as_bytes())
        {
            return Ok(false);
        }
    }
    let mut tmp = NamedTempFile::new_in(dir)?;
    tmp.write_all(data.as_bytes())?;
    publish(tmp, &dir.join(format!("{prefix}-{}.json", stamp())))?;
    for path in old.iter().rev().skip(9) {
        fs::remove_file(path)?;
    }
    Ok(true)
}

fn pdf_paths(state: &V) -> Result<Vec<String>> {
    let mut paths = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for board in state["boards"].as_array().ok_or("Missing boards")? {
        for card in board["cards"].as_array().ok_or("Missing cards")? {
            if let Some(path) = card["file"].as_str()
                && seen.insert(path)
            {
                paths.push(path.to_owned());
            }
        }
    }
    Ok(paths)
}

fn open_pdf(path: &str) -> Option<File> {
    let path = Path::new(path);
    if !path.is_absolute() || !path.extension()?.eq_ignore_ascii_case("pdf") || !path.is_file() {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let mut magic = [0; 5];
    file.read_exact(&mut magic).ok()?;
    file.rewind().ok()?;
    (magic == *b"%PDF-").then_some(file)
}

fn source_paths(state: &V) -> Vec<String> {
    let mut paths: Vec<_> = state["boards"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|b| b["cards"].as_array().into_iter().flatten())
        .chain(state["templates"].as_array().into_iter().flatten())
        .filter_map(|item| item["sourceFile"].as_str().map(str::to_owned))
        .collect();
    paths.sort();
    paths.dedup();
    paths
}

fn extension(path: &str) -> Result<String> {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if ext != "json" && !crate::imports::SUPPORTED.contains(&ext.as_str()) {
        return Err("Invalid source file type.".into());
    }
    Ok(ext)
}

pub fn managed(root: &Path, path: &str) -> bool {
    let Ok(file) = Path::new(path).canonicalize() else {
        return false;
    };
    ["Attachments", "Documents"].iter().any(|dir| {
        root.join(dir)
            .canonicalize()
            .is_ok_and(|folder| file.starts_with(folder))
    })
}

fn archive(root: &Path, dir: &Path, data: &str) -> Result<(String, usize, usize)> {
    let state = serde_json::from_str(data)?;
    let paths = pdf_paths(&state)?;
    let sources = source_paths(&state);
    let mut tmp = NamedTempFile::new_in(dir)?;
    let mut zip = ZipWriter::new(&mut tmp);
    let options = SimpleFileOptions::default();
    zip.start_file("workspace.json", options)?;
    zip.write_all(data.as_bytes())?;
    let mut included = Vec::new();
    for path in &paths {
        if let Some(mut file) = open_pdf(path) {
            let len = file.metadata()?.len();
            zip.start_file(
                format!("pdf/{}.pdf", included.len()),
                options
                    .compression_method(zip::CompressionMethod::Stored)
                    .large_file(len >= u32::MAX as u64),
            )?;
            if io::copy(&mut file, &mut zip)? != len {
                return Err("A PDF changed during backup. Try again.".into());
            }
            included.push(path);
        }
    }
    zip.start_file("pdfs.json", options)?;
    serde_json::to_writer(&mut zip, &included)?;
    let mut originals = Vec::new();
    for source in &sources {
        if !managed(root, source) || extension(source).is_err() {
            continue;
        }
        let mut file = File::open(source)?;
        let size = file.metadata()?.len();
        zip.start_file(
            format!("source/{}", originals.len()),
            options
                .compression_method(zip::CompressionMethod::Stored)
                .large_file(size >= u32::MAX as u64),
        )?;
        if io::copy(&mut file, &mut zip)? != size {
            return Err("An attachment changed during backup. Try again.".into());
        }
        originals.push(source);
    }
    zip.start_file("sources.json", options)?;
    serde_json::to_writer(&mut zip, &originals)?;
    zip.finish()?;
    let name = format!("Cortex-{}.zip", stamp());
    publish(tmp, &dir.join(&name))?;
    Ok((
        name,
        included.len() + originals.len(),
        paths.len() - included.len() + sources.len() - originals.len(),
    ))
}

fn read_json(file: impl Read) -> Result<V> {
    let mut bytes = Vec::new();
    file.take(128 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > 128 * 1024 * 1024 {
        return Err("Workspace JSON exceeds 128 MiB.".into());
    }
    Ok(serde_json::from_slice(&bytes)?)
}

fn restore(file: &Path, root: &Path) -> Result<V> {
    let src = File::open(file)?;
    if file
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("json"))
    {
        return read_json(src);
    }
    let mut zip = ZipArchive::new(src)?;
    let mut state = read_json(zip.by_name("workspace.json")?)?;
    let paths = pdf_paths(&state)?;
    let included: Vec<String> = serde_json::from_value(read_json(zip.by_name("pdfs.json")?)?)?;
    let originals: Vec<String> = if zip.file_names().any(|name| name == "sources.json") {
        serde_json::from_value(read_json(zip.by_name("sources.json")?)?)?
    } else {
        vec![]
    };
    if included.is_empty() && originals.is_empty() {
        return Ok(state);
    }
    let docs = root.join("Documents");
    fs::create_dir_all(&docs)?;
    let temp = tempfile::Builder::new()
        .prefix("Restored-")
        .tempdir_in(docs)?;
    let mut replacements = HashMap::new();
    // Never use an archive path as a destination. A restore must not write
    // over the original PDFs, even when restoring on the same computer.
    for (i, old) in included.iter().enumerate() {
        if !paths.contains(old) || replacements.contains_key(old) {
            return Err("Invalid document list.".into());
        }
        let mut entry = zip.by_name(&format!("pdf/{i}.pdf"))?;
        if entry.compression() != zip::CompressionMethod::Stored {
            return Err("Expected a stored PDF.".into());
        }
        let dest = temp.path().join(format!("{i}.pdf"));
        let mut magic = [0; 5];
        entry.read_exact(&mut magic)?;
        if magic != *b"%PDF-" {
            return Err("Invalid PDF in backup.".into());
        }
        let mut out = File::create(&dest)?;
        out.write_all(&magic)?;
        io::copy(&mut entry, &mut out)?;
        out.sync_all()?;
        let new = dest.to_str().ok_or("Invalid folder name")?.to_owned();
        if let Some(info) = state["documents"].as_object_mut()
            && let Some(value) = info.remove(old)
        {
            info.insert(new.clone(), value);
        }
        replacements.insert(old.clone(), new);
    }
    let known = source_paths(&state);
    for (i, old) in originals.iter().enumerate() {
        if !known.contains(old) || replacements.contains_key(old) {
            return Err("Invalid source list.".into());
        }
        let dest = temp.path().join(format!("Source-{i}.{}", extension(old)?));
        let mut entry = zip.by_name(&format!("source/{i}"))?;
        let mut out = File::create(&dest)?;
        if entry.compression() == zip::CompressionMethod::Stored {
            io::copy(&mut entry, &mut out)?;
        } else if io::copy(&mut entry.by_ref().take(128 * 1024 * 1024 + 1), &mut out)?
            > 128 * 1024 * 1024
        {
            return Err("Compressed source exceeds 128 MiB".into());
        }
        out.sync_all()?;
        replacements.insert(
            old.clone(),
            dest.to_str().ok_or("Invalid source path")?.to_owned(),
        );
    }
    let remap = |item: &mut V| {
        if let Some(new) = item["sourceFile"]
            .as_str()
            .and_then(|path| replacements.get(path))
        {
            item["sourceFile"] = json!(new);
        }
    };
    if let Some(templates) = state["templates"].as_array_mut() {
        templates.iter_mut().for_each(remap);
    }
    for board in state["boards"].as_array_mut().unwrap() {
        for card in board["cards"].as_array_mut().unwrap() {
            remap(card);
            if let Some(new) = card["file"].as_str().and_then(|p| replacements.get(p)) {
                card["file"] = json!(new);
            }
        }
    }
    let _ = temp.keep();
    Ok(state)
}

fn rclone() -> Command {
    // Finder-launched apps often don't inherit the interactive shell's PATH.
    #[cfg(target_os = "macos")]
    let path = ["/opt/homebrew/bin/rclone", "/usr/local/bin/rclone"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
        .unwrap_or("rclone");
    #[cfg(not(target_os = "macos"))]
    let path = "rclone";
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null()).arg("--ask-password=false");
    cmd
}

fn drives() -> Result<Vec<String>> {
    let out = rclone().args(["listremotes", "--json"]).output()?;
    if !out.status.success() {
        return Err("Cannot list rclone connections.".into());
    }
    let rows: Vec<V> = serde_json::from_slice(&out.stdout)?;
    Ok(rows
        .iter()
        .filter(|r| r["type"] == "drive")
        .filter_map(|r| r["name"].as_str())
        .filter(|name| {
            !name.is_empty() && !name.starts_with('-') && !name.contains([':', '/', '\\', ','])
        })
        .map(str::to_owned)
        .collect())
}

fn require_drive(remote: &str) -> Result<()> {
    if !drives()?.iter().any(|r| r == remote) {
        return Err("Reconnect this Google Drive account in rclone.".into());
    }
    Ok(())
}

fn upload(dir: &Path, name: &str, remote: &str) -> Result<()> {
    require_drive(remote)?;
    copy_to(rclone(), dir, name, &format!("{remote}:Cortex Backups"))
}

// rclone's single-file copyto can overwrite a different file even with
// --immutable. Directory copy enforces it. Match exactly one generated name.
fn copy_to(mut command: Command, dir: &Path, name: &str, target: &str) -> Result<()> {
    if !name.starts_with("Cortex-")
        || !name.ends_with(".zip")
        || !name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'.')
        || !dir.join(name).symlink_metadata()?.is_file()
    {
        return Err("Local backup unavailable.".into());
    }
    let output = command
        .args([
            "copy",
            "--max-depth",
            "1",
            "--include",
            &format!("/{name}"),
            "--checksum",
            "--immutable",
            "--retries",
            "1",
            "--low-level-retries",
            "2",
            "--contimeout",
            "10s",
            "--timeout",
            "1m",
        ])
        .arg(dir)
        .arg(target)
        .output()?;
    if !output.status.success() {
        return Err("Check your connection, Drive access and available space.".into());
    }
    Ok(())
}

// One replaceable JSON per installation. A change during upload keeps the
// newer revision pending. Failed transfers need no extra queue files.
fn upload_latest(
    db: &Connection,
    dir: &Path,
    send: impl Fn(&Path, &str, &str) -> Result<()>,
) -> Result<V> {
    use rusqlite::OptionalExtension;
    let job = db
        .query_row(
            "SELECT remote, device, revision, data FROM preferences JOIN state USING(id)
         WHERE id=1 AND remote != '' AND revision != uploaded",
            [],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )
        .optional()?;
    let Some((remote, device, revision, data)) = job else {
        return Ok(json!(false));
    };
    if device.len() != 24 || !device.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid device identifier".into());
    }
    let mut state: V = serde_json::from_str(&data)?;
    if let Some(object) = state.as_object_mut() {
        object.remove("_bundle");
        object.remove("_missingFiles");
    }
    let mut paths = pdf_paths(&state)?;
    paths.extend(source_paths(&state));
    paths.sort();
    if !paths.is_empty() {
        let key = serde_json::to_string(
            &paths
                .iter()
                .map(|p| {
                    let info = fs::metadata(p).ok();
                    (
                        p,
                        info.as_ref().map(|m| m.len()),
                        info.and_then(|m| m.modified().ok()),
                    )
                })
                .collect::<Vec<_>>(),
        )?;
        let previous: Option<String> = db
            .query_row(
                "SELECT name FROM file_bundle WHERE remote=? AND files=?",
                params![remote, key],
                |r| r.get(0),
            )
            .optional()?;
        let bundle = if let Some(name) = previous {
            name
        } else {
            let staging = tempfile::tempdir_in(dir)?;
            let (name, _, missing) = archive(
                dir.parent().ok_or("Workspace missing")?,
                staging.path(),
                &data,
            )?;
            send(&staging.path().join(&name), &remote, &name)?;
            db.execute(
                "INSERT OR REPLACE INTO file_bundle VALUES(?,?,?)",
                params![remote, key, name],
            )?;
            if missing > 0 {
                state["_missingFiles"] = json!(missing);
            }
            name
        };
        state["_bundle"] = json!(bundle);
    }
    let mut tmp = NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut tmp, &state)?;
    tmp.flush()?;
    send(tmp.path(), &remote, &format!("Cortex-Latest-{device}.json"))?;
    db.execute(
        "UPDATE preferences SET uploaded=? WHERE id=1 AND remote=?",
        params![revision, remote],
    )?;
    Ok(json!({"missing": state["_missingFiles"].as_u64().unwrap_or(0)}))
}

fn transfer(mut cmd: Command, from: &Path, to: &str) -> Result<()> {
    let result = cmd
        .args([
            "copyto",
            "--checksum",
            "--retries",
            "1",
            "--low-level-retries",
            "2",
            "--contimeout",
            "10s",
            "--timeout",
            "1m",
        ])
        .arg(from)
        .arg(to)
        .output()?;
    if !result.status.success() {
        return Err("Transfer failed. Check your connection and Drive access.".into());
    }
    Ok(())
}
fn allowed_backup(name: &str) -> bool {
    name.starts_with("Cortex-")
        && (name.ends_with(".zip") || name.ends_with(".json"))
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
}
fn list_files(mut cmd: Command, folder: &str) -> Result<V> {
    let output = cmd
        .args([
            "lsf",
            "--files-only",
            "--retries",
            "1",
            "--contimeout",
            "10s",
            "--timeout",
            "1m",
        ])
        .arg(folder)
        .output()?;
    if !output.status.success() {
        return Err(
            "Cannot read Cortex Backups. Check the folder and your Drive connection.".into(),
        );
    }
    let text = String::from_utf8(output.stdout)?;
    let mut files: Vec<_> = text.lines().filter(|name| allowed_backup(name)).collect();
    files.sort_unstable_by(|a, b| b.cmp(a));
    Ok(json!(files))
}
// Pair the latest JSON with its file archive to make one portable download.
// Only copy known file entries, and never extract paths supplied by Drive.
fn download(command: impl Fn() -> Command, dir: &Path, folder: &str, name: &str) -> Result<V> {
    let temp = tempfile::tempdir_in(dir)?;
    let fetch = |name: &str| -> Result<std::path::PathBuf> {
        if !allowed_backup(name) {
            return Err("Invalid backup name.".into());
        }
        let dest = temp.path().join(name);
        transfer(
            command(),
            Path::new(&format!("{folder}/{name}")),
            dest.to_str().ok_or("Invalid backup folder")?,
        )?;
        Ok(dest)
    };
    let dest = fetch(name)?;
    let mut saved = dir.join(format!("Downloaded-{}-{name}", stamp()));
    if name.ends_with(".json") {
        let mut state = read_json(File::open(&dest)?)?;
        if let Some(bundle) = state.as_object_mut().and_then(|obj| obj.remove("_bundle")) {
            let bundle = bundle
                .as_str()
                .filter(|s| s.ends_with(".zip"))
                .ok_or("Invalid attachment archive")?;
            let mut files = ZipArchive::new(File::open(fetch(bundle)?)?)?;
            let mut tmp = NamedTempFile::new_in(dir)?;
            let mut zip = ZipWriter::new(&mut tmp);
            zip.start_file("workspace.json", SimpleFileOptions::default())?;
            serde_json::to_writer(&mut zip, &state)?;
            for i in 0..files.len() {
                let file = files.by_index(i)?;
                let key = file.name();
                if key == "workspace.json" {
                    continue;
                }
                let valid = matches!(key, "pdfs.json" | "sources.json")
                    || key
                        .strip_prefix("pdf/")
                        .and_then(|s| s.strip_suffix(".pdf"))
                        .is_some_and(|s| s.parse::<usize>().is_ok())
                    || key
                        .strip_prefix("source/")
                        .is_some_and(|s| s.parse::<usize>().is_ok());
                if !valid {
                    return Err("Unexpected backup entry".into());
                }
                zip.raw_copy_file(file)?;
            }
            zip.finish()?;
            saved.set_extension("zip");
            publish(tmp, &saved)?;
            return Ok(json!(saved));
        }
    }
    fs::rename(dest, &saved)?;
    Ok(json!(saved))
}
fn pending(db: &Connection) -> Result<Vec<(String, String)>> {
    let mut query = db.prepare("SELECT name,remote FROM backup_queue ORDER BY rowid")?;
    Ok(query
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?)
}

fn retry(db: &Connection, dir: &Path, send: impl Fn(&Path, &str, &str) -> Result<()>) -> Result<V> {
    let mut errors = Vec::new();
    for (name, remote) in pending(db)? {
        match send(dir, &name, &remote) {
            Ok(()) => {
                db.execute("DELETE FROM backup_queue WHERE name=?", [&name])?;
            }
            Err(e) => errors.push(e.to_string()),
        }
    }
    Ok(json!(errors))
}

pub fn call(path: &Path, data: &V) -> Result<V> {
    let root = path.parent().ok_or("Missing workspace directory")?;
    let dir = root.join("Backups");
    let action = data["action"].as_str().unwrap_or_default();
    if action == "source" {
        open::that(crate::source_folder().ok_or("Source folder unavailable")?)?;
        return Ok(V::Null);
    }
    if action == "attachments" {
        let folder = root.join("Attachments");
        fs::create_dir_all(&folder)?;
        open::that(folder)?;
        return Ok(V::Null);
    }
    if action == "workspace" {
        open::that(root)?;
        return Ok(V::Null);
    }
    if action == "drives" {
        return Ok(json!(drives()?));
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    let saved = || -> Result<String> { read(&db)?.ok_or_else(|| "No saved workspace".into()) };
    match action {
        "pending" => return Ok(json!(pending(&db)?)),
        "cancel" => {
            db.execute(
                "DELETE FROM backup_queue WHERE name=?",
                [data["name"].as_str().ok_or("Missing job")?],
            )?;
            return Ok(V::Null);
        }
        "retry" => return retry(&db, &dir, upload),
        _ => {}
    }
    fs::create_dir_all(&dir)?;
    match action {
        "open" => open::that(&dir)?,
        "snapshot" | "recovery" => {
            return Ok(json!(snapshot(&dir, &saved()?, action == "recovery")?));
        }
        "latest" => {
            return upload_latest(&db, &dir, |source, remote, name| {
                require_drive(remote)?;
                transfer(rclone(), source, &format!("{remote}:Cortex Backups/{name}"))
            });
        }
        "list" | "download" => {
            let remote = data["remote"].as_str().ok_or("Choose a connection.")?;
            require_drive(remote)?;
            let folder = format!("{remote}:Cortex Backups");
            if action == "list" {
                return list_files(rclone(), &folder);
            }
            return download(
                rclone,
                &dir,
                &folder,
                data["name"].as_str().ok_or("Choose a backup.")?,
            );
        }
        "create" => {
            let dest = match data["target"].as_str() {
                Some("folder") => {
                    let Some(folder) = rfd::FileDialog::new()
                        .set_title("Choose a backup folder")
                        .pick_folder()
                    else {
                        return Ok(V::Null);
                    };
                    folder
                }
                Some("local" | "drive") => dir,
                _ => return Err("Unknown backup destination".into()),
            };
            let (name, included, missing) = archive(root, &dest, &saved()?)?;
            if data["target"] == "drive" {
                let remote = data["remote"].as_str().ok_or("Choose a Drive account.")?;
                db.execute(
                    "INSERT INTO backup_queue VALUES(?,?)",
                    params![name, remote],
                )?;
            }
            return Ok(json!({"file":dest.join(name),"included":included,"missing":missing}));
        }
        "restore" => {
            if let Some(file) = rfd::FileDialog::new()
                .set_directory(&dir)
                .add_filter("Cortex backup", &["zip", "json"])
                .pick_file()
            {
                let confirmed = rfd::MessageDialog::new()
                    .set_title("Restore Cortex workspace?")
                    .set_description(format!("Replace all boards with the backup at {}? A recovery copy will be saved first.", file.display()))
                    .set_buttons(rfd::MessageButtons::YesNo)
                    .show();
                if confirmed == rfd::MessageDialogResult::Yes {
                    return restore(&file, root);
                }
            }
        }
        _ => return Err("Unknown backup action.".into()),
    }
    Ok(V::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{database, store};

    #[test]
    fn portable_zip_restores_shared_pdf_and_marks_after_move() -> Result<()> {
        let root = tempfile::tempdir()?;
        let file = root.path().join("sample 📝.PDF");
        let missing = root.path().join("missing.pdf");
        let pdf = b"%PDF-1.5\nTest data";
        fs::write(&file, pdf)?;
        let mut state =
            json!({"boards":[{"cards":[{"file":file},{"file":file},{"file":missing}]}]});
        state["documents"][file.to_str().unwrap()] = json!({"page":3,"marks":{"3":["example"]}});
        let (name, included, skipped) = archive(root.path(), root.path(), &state.to_string())?;
        assert_eq!((included, skipped), (1, 1));
        fs::remove_file(&file)?;
        let dest = tempfile::tempdir()?;
        let restored = restore(&root.path().join(name), dest.path())?;
        let cards = &restored["boards"][0]["cards"];
        let new = cards[0]["file"].as_str().unwrap();
        assert!(Path::new(new).starts_with(dest.path().join("Documents")));
        assert_eq!(fs::read(new)?, pdf);
        assert_eq!(cards[1]["file"], new);
        assert_eq!(cards[2]["file"], json!(missing));
        assert_eq!(restored["documents"][new]["marks"]["3"][0], "example");
        assert!(restored["documents"].get(file.to_str().unwrap()).is_none());
        Ok(())
    }

    #[test]
    fn portable_attachments_round_trip_across_workspaces() -> Result<()> {
        let root = tempfile::tempdir()?;
        let dest = tempfile::tempdir()?;
        let mut cards = Vec::new();
        for ext in ["docx", "png", "mp4", "wav", "md", "txt"] {
            let path = root.path().join(format!("Course notes.{ext}"));
            if ext == "docx" {
                let mut zip = ZipWriter::new(File::create(&path)?);
                zip.start_file("word/document.xml", SimpleFileOptions::default())?;
                zip.write_all(b"<document><body/></document>")?;
                zip.finish()?;
            } else {
                fs::write(&path, ext)?;
            }
            cards.push(crate::imports::import(root.path(), &path)?);
            fs::remove_file(path)?;
        }
        cards.push(cards[2].clone());
        let state = json!({"boards":[{"cards":cards}]});
        let (name, included, skipped) = archive(root.path(), dest.path(), &state.to_string())?;
        assert_eq!((included, skipped), (6, 0));
        drop(root);
        let restored = restore(&dest.path().join(name), dest.path())?;
        let entries = restored["boards"][0]["cards"].as_array().unwrap();
        for item in entries {
            let path = item["sourceFile"].as_str().unwrap();
            assert!(managed(dest.path(), path));
            if item["kind"] == "docx" {
                assert_eq!(
                    crate::reader::word(Path::new(path))?["body"],
                    "<document><body/></document>"
                );
            } else {
                assert_eq!(fs::read_to_string(path)?, extension(path)?);
            }
        }
        assert_eq!(entries[2]["sourceFile"], entries[6]["sourceFile"]);
        Ok(())
    }

    #[test]
    fn failed_transfer_survives_restart_and_uses_original_snapshot() -> Result<()> {
        let root = tempfile::tempdir()?;
        let path = root.path().join("workspace.sqlite");
        let db = database(&path, &root.path().join("none"))?;
        let state = json!({"boards":[{"name":"Offline","cards":[]}]});
        store(&db, &state.to_string())?;
        let archive = call(
            &path,
            &json!({"action":"create","target":"drive","remote":"Example"}),
        )?;
        let dir = root.path().join("Backups");
        let errors = retry(&db, &dir, |_, _, _| Err("offline".into()))?;
        assert_eq!(errors, json!(["offline"]));
        drop(db);
        let db = database(&path, &root.path().join("none"))?;
        store(&db, r#"{"boards":[{"name":"New edits","cards":[]}]}"#)?;
        assert_eq!(pending(&db)?.len(), 1);
        retry(&db, &dir, |folder, name, remote| {
            assert_eq!(remote, "Example");
            assert_eq!(json!(folder.join(name)), archive["file"]);
            assert_eq!(restore(&folder.join(name), root.path())?, state);
            Ok(())
        })?;
        assert!(pending(&db)?.is_empty());
        assert!(read(&db)?.unwrap().contains("New edits"));
        Ok(())
    }

    #[test]
    fn rclone_copy_to_isolated_folder() -> Result<()> {
        // Exercise the real CLI when available, without a network or user account.
        if rclone().arg("version").output().is_err() {
            return Ok(());
        }
        let root = tempfile::tempdir()?;
        let config = root.path().join("rclone.conf");
        fs::write(&config, "")?;
        let name = "Cortex-test.zip";
        let source = root.path().join(name);
        let folder = root.path().join("Cortex Backups");
        let dest = folder.join(name);
        fs::write(root.path().join("Cortex-other.zip"), b"private")?;
        fs::write(&source, b"test archive")?;
        let isolated = || {
            let mut command = rclone();
            command.arg("--config").arg(&config);
            command
        };
        copy_to(isolated(), root.path(), name, folder.to_str().unwrap())?;
        copy_to(isolated(), root.path(), name, folder.to_str().unwrap())?;
        assert_eq!(fs::read(&dest)?, b"test archive");
        assert_eq!(fs::read_dir(&folder)?.count(), 1);
        fs::write(&source, b"different data")?;
        assert!(copy_to(isolated(), root.path(), name, folder.to_str().unwrap()).is_err());
        assert_eq!(fs::read(&dest)?, b"test archive");
        Ok(())
    }

    #[test]
    fn cancel_only_removes_the_job() -> Result<()> {
        let root = tempfile::tempdir()?;
        let path = root.path().join("workspace.sqlite");
        let db = database(&path, &root.path().join("none"))?;
        store(&db, r#"{"boards":[{"cards":[]}]}"#)?;
        let backup = call(
            &path,
            &json!({"action":"create","target":"drive","remote":"Example"}),
        )?;
        let jobs = pending(&db)?;
        call(&path, &json!({"action":"cancel","name":jobs[0].0}))?;
        assert!(pending(&db)?.is_empty());
        assert!(Path::new(backup["file"].as_str().unwrap()).is_file());
        Ok(())
    }

    #[test]
    fn rotation_preserves_manual_backups_and_ignores_unchanged_data() -> Result<()> {
        let root = tempfile::tempdir()?;
        let dir = root.path();
        let manual = dir.join("Auto-2026-01-01-010203Z-my-own-doc.json");
        fs::write(&manual, b"manual")?;
        snapshot(dir, "recovery", true)?;
        snapshot(dir, "test", false)?;
        snapshot(dir, "test", false)?;
        assert_eq!(fs::read_dir(dir)?.count(), 3);
        for i in 0..14 {
            snapshot(dir, &i.to_string(), false)?;
        }
        assert_eq!(fs::read_dir(dir)?.count(), 12);
        assert_eq!(fs::read(manual)?, b"manual");
        assert!(fs::read_dir(dir)?.any(|item| {
            item.unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with("Before-restore-")
        }));
        Ok(())
    }

    #[test]
    fn corrupt_or_incomplete_archive_does_not_replace_workspace() -> Result<()> {
        let root = tempfile::tempdir()?;
        let path = root.path().join("workspace.sqlite");
        let db = database(&path, &root.path().join("none"))?;
        let original = r#"{"boards":[{"cards":[]}]}"#;
        store(&db, original)?;
        let file = root.path().join("corrupt.zip");
        fs::write(&file, b"not a zip")?;
        assert!(restore(&file, root.path()).is_err());
        let mut zip = ZipWriter::new(File::create(&file)?);
        zip.start_file("workspace.json", SimpleFileOptions::default())?;
        zip.write_all(br#"{"boards":[{"cards":[{"file":"../my.pdf"}]}]}"#)?;
        zip.start_file("pdfs.json", SimpleFileOptions::default())?;
        zip.write_all(br#"["../my.pdf"]"#)?;
        zip.finish()?;
        assert!(restore(&file, root.path()).is_err());
        assert_eq!(read(&db)?.as_deref(), Some(original));
        assert_eq!(fs::read_dir(root.path().join("Documents"))?.count(), 0);
        Ok(())
    }

    #[test]
    fn latest_download_pairs_new_edits_with_original_files() -> Result<()> {
        use std::cell::Cell;
        let root = tempfile::tempdir()?;
        let base = root.path();
        let db = database(&base.join("db"), &base.join("none"))?;
        let dir = base.join("Backups");
        let remote = base.join("Drive");
        fs::create_dir(&dir)?;
        fs::create_dir(&remote)?;
        let pdf = base.join("a.pdf");
        let text = base.join("notes.md");
        fs::write(&pdf, b"%PDF-1.5 example")?;
        fs::write(&text, "original")?;
        let first = crate::imports::import(base, &pdf)?;
        let second = crate::imports::import(base, &text)?;
        fs::remove_file(pdf)?;
        fs::remove_file(text)?;
        let movie = base.join("offline.mp4");
        let bytes = vec![0xAB; 65536];
        fs::write(&movie, &bytes)?;
        let third = crate::imports::import(base, &movie)?;
        fs::remove_file(movie)?;
        let mut state = json!({"boards":[{"cards":[first,second,third]}]});
        store(&db, &state.to_string())?;
        assert_eq!(
            upload_latest(&db, &dir, |_, _, _| panic!("opt-in required"))?,
            false
        );
        crate::settings::update(&db, &json!({"action":"drive","remote":"fake"}))?;
        assert!(upload_latest(&db, &dir, |_, _, _| Err("offline".into())).is_err());
        assert_eq!(crate::settings::preferences(&db)?["pending"], true);
        let count = Cell::new(0);
        let send = |src: &Path, _: &str, name: &str| -> Result<()> {
            count.set(count.get() + 1);
            fs::copy(src, remote.join(name))?;
            Ok(())
        };
        upload_latest(&db, &dir, send)?;
        assert_eq!(count.get(), 2);
        assert_eq!(crate::settings::preferences(&db)?["pending"], false);
        state["boards"][0]["cards"][1]["body"] = json!("newest");
        store(&db, &state.to_string())?;
        upload_latest(&db, &dir, send)?;
        assert_eq!(count.get(), 3);
        assert_eq!(upload_latest(&db, &dir, send)?, false);
        if rclone().arg("version").output().is_err() {
            return Ok(());
        }
        let config = base.join("rclone.conf");
        fs::write(&config, "")?;
        let isolated = || {
            let mut cmd = rclone();
            cmd.arg("--config").arg(&config);
            cmd
        };
        let folder = remote.to_str().unwrap();
        let files = list_files(isolated(), folder)?;
        assert_eq!(files.as_array().unwrap().len(), 2);
        let latest = files[0].as_str().unwrap();
        assert!(latest.ends_with(".json"));
        let downloaded = download(isolated, &dir, folder, latest)?;
        let other = tempfile::tempdir()?;
        let restored = restore(Path::new(downloaded.as_str().unwrap()), other.path())?;
        let cards = &restored["boards"][0]["cards"];
        assert_eq!(cards[1]["body"], "newest");
        assert_eq!(
            fs::read(cards[0]["file"].as_str().unwrap())?,
            b"%PDF-1.5 example"
        );
        assert_eq!(
            fs::read_to_string(cards[1]["sourceFile"].as_str().unwrap())?,
            "original"
        );
        assert_eq!(fs::read(cards[2]["sourceFile"].as_str().unwrap())?, bytes);
        assert!(download(isolated, &dir, folder, "../other.zip").is_err());
        Ok(())
    }

    #[test]
    fn edits_during_upload_remain_pending() -> Result<()> {
        let root = tempfile::tempdir()?;
        let db = database(&root.path().join("db"), &root.path().join("none"))?;
        crate::settings::update(&db, &json!({"action":"drive","remote":"fake"}))?;
        store(&db, r#"{"boards":[{"cards":[]}]}"#)?;
        upload_latest(&db, root.path(), |_, _, _| {
            store(&db, r#"{"boards":[{"cards":[],"name":"edited"}]}"#)
        })?;
        assert_eq!(crate::settings::preferences(&db)?["pending"], true);
        Ok(())
    }
}
