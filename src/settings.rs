// Local preferences and recent activity are independent of workspace exports.
use crate::{Connection, Result, V, json};
use rusqlite::params;

pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS preferences (
          id INTEGER PRIMARY KEY, seconds INTEGER DEFAULT 4, remote TEXT DEFAULT '',
          device TEXT NOT NULL, revision INTEGER DEFAULT 1, uploaded INTEGER DEFAULT 0
        );
        INSERT OR IGNORE INTO preferences(id,device) VALUES(1, lower(hex(randomblob(12))));
        CREATE TRIGGER IF NOT EXISTS workspace_changed AFTER INSERT ON state
        BEGIN UPDATE preferences SET revision = revision + 1 WHERE id=1; END;
        CREATE TABLE IF NOT EXISTS file_bundle (remote TEXT PRIMARY KEY, files TEXT, name TEXT);
        CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, event TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS limit_activity AFTER INSERT ON activity
        BEGIN DELETE FROM activity WHERE id <= NEW.id - 300; END;
    ",
    )?;
    Ok(())
}

pub fn load(db: &Connection) -> Result<V> {
    let mut query = db.prepare("SELECT event FROM activity ORDER BY id DESC LIMIT 300")?;
    let mut entries = Vec::new();
    for event in query.query_map([], |row| row.get::<_, String>(0))? {
        entries.push(serde_json::from_str::<V>(&event?)?);
    }
    let mut prefs = preferences(db)?;
    prefs["activity"] = json!(entries);
    Ok(prefs)
}

pub fn preferences(db: &Connection) -> Result<V> {
    Ok(db.query_row("SELECT seconds,remote,revision != uploaded FROM preferences WHERE id=1", [], |r| {
        Ok(json!({"seconds":r.get::<_,i64>(0)?, "remote":r.get::<_,String>(1)?, "pending":r.get::<_,bool>(2)?}))
    })?)
}

pub fn update(db: &Connection, data: &V) -> Result<V> {
    match data["action"].as_str() {
        Some("log") => {
            let event = &data["event"];
            if !event["message"].is_string() || event.to_string().len() > 2048 {
                return Err("Invalid activity".into());
            }
            db.execute("INSERT INTO activity(event) VALUES(?)", [event.to_string()])?;
        }
        Some("clear") => {
            db.execute("DELETE FROM activity", [])?;
        }
        Some("interval") => {
            let seconds = data["seconds"]
                .as_i64()
                .filter(|n| (1..=86400).contains(n))
                .ok_or("Choose 1 to 86400 seconds.")?;
            db.execute("UPDATE preferences SET seconds=? WHERE id=1", [seconds])?;
        }
        Some("drive") => {
            let remote = data["remote"]
                .as_str()
                .ok_or("Choose a Drive connection.")?;
            db.execute(
                "UPDATE preferences SET remote=?,uploaded=0 WHERE id=1",
                params![remote],
            )?;
        }
        _ => return Err("Unknown setting".into()),
    }
    Ok(V::Null)
}

#[test]
fn settings_and_activity_stay_local() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path().join("test.sqlite");
    let db = crate::database(&path, &root.path().join("none"))?;
    assert_eq!(load(&db)?["seconds"], 4);
    assert!(update(&db, &json!({"action":"interval","seconds":0})).is_err());
    update(&db, &json!({"action":"interval","seconds":12}))?;
    for i in 0..305 {
        update(
            &db,
            &json!({"action":"log","event":{"message":"Saved","at":i}}),
        )?;
    }
    drop(db);
    let db = crate::database(&path, &root.path().join("none"))?;
    let loaded = load(&db)?;
    assert_eq!(loaded["seconds"], 12);
    assert_eq!(loaded["activity"].as_array().unwrap().len(), 300);
    assert_eq!(loaded["activity"][0]["at"], 304);
    update(&db, &json!({"action":"clear"}))?;
    assert_eq!(load(&db)?["activity"], json!([]));
    Ok(())
}
