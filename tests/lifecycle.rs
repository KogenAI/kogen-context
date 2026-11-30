//! The replay harness of the index lifecycle model
//! `.kogen/intents/quint-spec-replay-overhaul/model.qnt`. Every `run <name> =`
//! of the model is a required path; this harness replays each one, in the
//! model's order, against the real `kogen-context` binary on real Git
//! checkouts in temporary directories. Every search is compared byte for
//! byte with the same search on a plain copy of the checkout without `.git`
//! and with an unused cache. A required path without a replay fails before
//! anything is replayed; a failing replay panics with `replay <name>:`.
//! Run with `--nocapture` to see the `evidence` and `replayed` lines.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::time::{Duration, SystemTime};

/// 2020-01-01T00:00:00Z
const AGED_SECONDS: u64 = 1_577_836_800;
const MODEL: &str = ".kogen/intents/quint-spec-replay-overhaul/model.qnt";
const LITERAL: &str = "render";

const APP: [(&str, &str); 3] = [
    ("README.md", "Call render to draw.\n"),
    ("src/list.go", "package view\n\nfunc list() { render() }\n"),
    (
        "src/view.go",
        "package view\n\nfunc render() int { return 1 }\n",
    ),
];

const SMALL: [(&str, &str); 2] = [
    ("README.md", "Call render to draw.\n"),
    (
        "src/view.go",
        "package view\n\nfunc render() int { return 1 }\n",
    ),
];

struct Scenario {
    dir: PathBuf,
    next_plain: usize,
}

impl Scenario {
    fn new(name: &str) -> Scenario {
        let base = fs::canonicalize(std::env::temp_dir()).unwrap();
        let dir = base.join(format!("kogen-lifecycle-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("home")).unwrap();
        Scenario { dir, next_plain: 0 }
    }

    fn cache(&self) -> PathBuf {
        self.dir.join("cache")
    }

    fn path(&self, rel: &str) -> PathBuf {
        self.dir.join(rel)
    }

    fn write(&self, rel: &str, content: &str) {
        let file = self.path(rel);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, content).unwrap();
    }

    fn git(&self, dir: &str, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"])
            .args(["-c", "init.defaultBranch=main"])
            .args(args)
            .current_dir(self.path(dir))
            .env_clear()
            .env("PATH", std::env::var_os("PATH").unwrap())
            .env("HOME", self.path("home"))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_AUTHOR_NAME", "Kogen")
            .env("GIT_AUTHOR_EMAIL", "kogen@example.invalid")
            .env("GIT_AUTHOR_DATE", "2020-01-01T00:00:00Z")
            .env("GIT_COMMITTER_NAME", "Kogen")
            .env("GIT_COMMITTER_EMAIL", "kogen@example.invalid")
            .env("GIT_COMMITTER_DATE", "2020-01-01T00:00:00Z")
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap()
    }

    /// A committed Git checkout.
    fn checkout(&self, name: &str, files: &[(&str, &str)]) {
        for (rel, content) in files {
            self.write(&format!("{name}/{rel}"), content);
        }
        self.git(name, &["init", "-q"]);
        self.commit(name);
    }

    fn commit(&self, name: &str) {
        self.git(name, &["add", "-A"]);
        self.git(name, &["commit", "-q", "-m", "change"]);
    }

    fn head(&self, name: &str) -> String {
        self.git(name, &["rev-parse", "HEAD"]).trim().to_owned()
    }

    /// Gives every file outside `.git` a whole-second modification time in
    /// 2020 and waits until its change time is more than 2 seconds old.
    fn age(&self) {
        let aged = SystemTime::UNIX_EPOCH + Duration::from_secs(AGED_SECONDS);
        fn walk(dir: &Path, aged: SystemTime) {
            for entry in fs::read_dir(dir).unwrap().flatten() {
                let kind = entry.file_type().unwrap();
                if kind.is_dir() {
                    if entry.file_name() != ".git" {
                        walk(&entry.path(), aged);
                    }
                } else if kind.is_file() {
                    set_mtime(&entry.path(), aged);
                }
            }
        }
        walk(&self.path("app"), aged);
        std::thread::sleep(Duration::from_millis(3200));
    }

    fn command(&self, empty_path: bool) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_kogen-context"));
        command
            .arg("request")
            .env("XDG_CACHE_HOME", self.cache())
            .env("HOME", self.path("home"));
        if empty_path {
            let empty = self.path("empty-path");
            fs::create_dir_all(&empty).unwrap();
            command.env("PATH", empty);
        }
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        command
    }

    fn run(&self, root: &Path, empty_path: bool) -> Output {
        let mut child = self.command(empty_path).spawn().unwrap();
        feed(&mut child, root);
        child.wait_with_output().unwrap()
    }

    /// Searches the checkout `app` and checks that the search exited 0 with
    /// empty stderr and printed byte for byte what the same search prints on
    /// a plain copy of the checkout without `.git` and with an unused cache.
    /// Returns the stdout.
    fn search(&mut self, empty_path: bool) -> String {
        let root = self.path("app");
        let out = self.run(&root, empty_path);
        assert_eq!(out.status.code(), Some(0), "a search did not exit 0");
        assert!(
            out.stderr.is_empty(),
            "stderr: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        self.next_plain += 1;
        let plain_dir = self.path(&format!("plain-{}", self.next_plain));
        copy_without_git(&root, &plain_dir.join("app"));
        let plain_root = plain_dir.join("app");
        let mut command = self.command(empty_path);
        let unused = plain_dir.join("unused-cache");
        command
            .env("XDG_CACHE_HOME", &unused)
            .env("HOME", plain_dir.join("unused-home"));
        let mut child = command.spawn().unwrap();
        feed(&mut child, &plain_root);
        let plain = child.wait_with_output().unwrap();
        assert!(!unused.exists() && !plain_dir.join("unused-home").exists());
        fs::remove_dir_all(&plain_dir).unwrap();
        assert_eq!(out.status.code(), plain.status.code());
        assert_eq!(out.stdout, plain.stdout, "the search differs from a scan");
        String::from_utf8(out.stdout).unwrap()
    }

    /// The files in the cache directory, relative to it, with their bytes
    /// and what `lstat` shows (the modification time included).
    fn cache_state(&self) -> BTreeMap<PathBuf, String> {
        let mut state = BTreeMap::new();
        if self.cache().exists() {
            record(&self.cache(), &mut state);
        }
        state
    }

    fn cache_files(&self) -> Vec<String> {
        let mut files = Vec::new();
        fn walk(dir: &Path, base: &Path, files: &mut Vec<String>) {
            for entry in fs::read_dir(dir).unwrap().flatten() {
                if entry.file_type().unwrap().is_dir() {
                    walk(&entry.path(), base, files);
                } else {
                    let rel = entry.path().strip_prefix(base).unwrap().to_owned();
                    files.push(rel.to_str().unwrap().to_owned());
                }
            }
        }
        if self.cache().exists() {
            walk(&self.cache(), &self.cache(), &mut files);
        }
        files.sort();
        files
    }

    fn commit_file(&self, commit: &str) -> String {
        format!("kogen-context/index-v1/commits/{commit}")
    }

    fn tree_file(&self, commit: &str, root: &str) -> String {
        let canonical = fs::canonicalize(self.path(root)).unwrap();
        format!(
            "kogen-context/index-v1/trees/{commit}-{}",
            fnv1a(canonical.to_str().unwrap().as_bytes())
        )
    }
}

impl Drop for Scenario {
    fn drop(&mut self) {
        let _ = fs::set_permissions(self.cache(), fs::Permissions::from_mode(0o700));
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn feed(child: &mut std::process::Child, root: &Path) {
    let mut stdin = child.stdin.take().unwrap();
    let request = format!(
        "{{\"version\":1,\"root\":\"{}\",\"operation\":\"search\",\"literal\":\"{LITERAL}\",\"order\":\"path\"}}\n",
        root.to_str().unwrap()
    );
    stdin.write_all(request.as_bytes()).unwrap();
}

fn set_mtime(path: &Path, time: SystemTime) {
    fs::File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(time)
        .unwrap();
}

fn fnv1a(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash = (hash ^ u64::from(b)).wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn copy_without_git(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        if entry.file_name() == ".git" {
            continue;
        }
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_without_git(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn record(path: &Path, state: &mut BTreeMap<PathBuf, String>) {
    let meta = fs::symlink_metadata(path).unwrap();
    let content = if meta.is_file() {
        format!("{:?}", fs::read(path).unwrap())
    } else {
        String::new()
    };
    state.insert(
        path.to_owned(),
        format!(
            "mode {:o} ino {} size {} mtime {}.{} ctime {}.{} {content}",
            meta.mode(),
            meta.ino(),
            meta.size(),
            meta.mtime(),
            meta.mtime_nsec(),
            meta.ctime(),
            meta.ctime_nsec()
        ),
    );
    if meta.is_dir() {
        for entry in fs::read_dir(path).unwrap().flatten() {
            record(&entry.path(), state);
        }
    }
}

fn matches(output: &str) -> Vec<String> {
    let mut found = Vec::new();
    for part in output.split("{\"path\":").skip(1) {
        let path = part.split('"').nth(1).unwrap();
        let line = part
            .split("\"line\":")
            .nth(1)
            .unwrap()
            .split(',')
            .next()
            .unwrap();
        found.push(format!("{path}:{line}"));
    }
    found
}

fn sorted(mut files: Vec<String>) -> Vec<String> {
    files.sort();
    files
}

/// Every line of the form `run <name> =` of the model, in order.
fn required_paths(source: &str) -> Vec<String> {
    let mut names = Vec::new();
    for line in source.lines() {
        let Some(rest) = line.trim_start().strip_prefix("run") else {
            continue;
        };
        if !rest.starts_with(char::is_whitespace) {
            continue;
        }
        let rest = rest.trim_start();
        let end = rest
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(rest.len());
        let name = &rest[..end];
        if name.is_empty() || !rest[end..].trim_start().starts_with('=') {
            continue;
        }
        names.push(name.to_owned());
    }
    names
}

/// The replay of one required path, or `None` when the harness has none.
fn replay(name: &str) -> Option<fn()> {
    match name {
        "coldBuild" => Some(cold_build),
        "warmReuse" => Some(warm_reuse),
        "overlayEdits" => Some(overlay_edits),
        "revisionMove" => Some(revision_move),
        "racyRebuild" => Some(racy_rebuild),
        "invalidRebuild" => Some(invalid_rebuild),
        "unwritableCache" => Some(unwritable_cache),
        "gitFailure" => Some(git_failure),
        _ => None,
    }
}

/// The first search of an aged checkout leaves exactly the commit index and
/// the tree snapshot of HEAD in the cache.
fn cold_build() {
    let mut s = Scenario::new("coldBuild");
    s.checkout("app", &APP);
    s.age();
    let out = s.search(false);
    assert_eq!(
        matches(&out),
        ["README.md:1", "src/list.go:3", "src/view.go:3"]
    );
    let commit = s.head("app");
    assert_eq!(
        s.cache_files(),
        sorted(vec![s.commit_file(&commit), s.tree_file(&commit, "app")])
    );
}

/// A second search leaves every cache file's bytes and modification time
/// unchanged.
fn warm_reuse() {
    let mut s = Scenario::new("warmReuse");
    s.checkout("app", &APP);
    s.age();
    s.search(false);
    let noted = s.cache_state();
    s.search(false);
    assert_eq!(s.cache_state(), noted, "a warm search rewrote the cache");
}

/// After one file is edited, one added and one deleted, the next search
/// lists matches only from the working tree and the cache is unchanged.
fn overlay_edits() {
    let mut s = Scenario::new("overlayEdits");
    s.checkout("app", &APP);
    s.age();
    s.search(false);
    s.write("app/README.md", "Draw it.\n");
    s.write("app/src/new.go", "package view\n\nvar n = render\n");
    fs::remove_file(s.path("app/src/list.go")).unwrap();
    let noted = s.cache_state();
    let out = s.search(false);
    assert_eq!(matches(&out), ["src/new.go:3", "src/view.go:3"]);
    assert_eq!(
        s.cache_state(),
        noted,
        "an overlay search rewrote the cache"
    );
}

/// After a new commit changes the files, the next search lists matches only
/// of the new commit's tree, and the cache holds the commit index of each of
/// the two commits.
fn revision_move() {
    let mut s = Scenario::new("revisionMove");
    s.checkout("app", &APP);
    s.age();
    s.search(false);
    let first = s.head("app");
    fs::remove_file(s.path("app/src/list.go")).unwrap();
    s.write("app/src/other.go", "package view\n\nvar o = render\n");
    s.commit("app");
    let second = s.head("app");
    assert_ne!(first, second);
    let out = s.search(false);
    assert_eq!(
        matches(&out),
        ["README.md:1", "src/other.go:3", "src/view.go:3"]
    );
    assert_eq!(
        s.cache_files(),
        sorted(vec![
            s.commit_file(&first),
            s.commit_file(&second),
            s.tree_file(&first, "app"),
            s.tree_file(&second, "app"),
        ])
    );
}

/// A search of a checkout with recent files leaves a snapshot that is
/// replaced by a search more than 2 seconds later, with the commit index
/// unchanged, and a further search leaves the cache unchanged.
fn racy_rebuild() {
    let mut s = Scenario::new("racyRebuild");
    s.checkout("app", &SMALL);
    s.search(false);
    let commit = s.head("app");
    let commit_path = s.cache().join(s.commit_file(&commit));
    let tree_path = s.cache().join(s.tree_file(&commit, "app"));
    let saved_commit = fs::read(&commit_path).unwrap();
    let saved_tree = fs::read(&tree_path).unwrap();
    std::thread::sleep(Duration::from_millis(3200));
    let out = s.search(false);
    assert_eq!(matches(&out), ["README.md:1", "src/view.go:3"]);
    assert_eq!(
        fs::read(&commit_path).unwrap(),
        saved_commit,
        "the commit index changed"
    );
    assert_ne!(
        fs::read(&tree_path).unwrap(),
        saved_tree,
        "the racy tree snapshot was not replaced"
    );
    let noted = s.cache_state();
    s.search(false);
    assert_eq!(s.cache_state(), noted, "a warm search rewrote the cache");
}

/// After the commit index and the tree snapshot are truncated by one byte
/// each, the next search is correct and the commit index is again byte for
/// byte the same.
fn invalid_rebuild() {
    let mut s = Scenario::new("invalidRebuild");
    s.checkout("app", &SMALL);
    s.age();
    s.search(false);
    let commit = s.head("app");
    let commit_path = s.cache().join(s.commit_file(&commit));
    let tree_path = s.cache().join(s.tree_file(&commit, "app"));
    let saved_commit = fs::read(&commit_path).unwrap();
    let saved_tree = fs::read(&tree_path).unwrap();
    for path in [&commit_path, &tree_path] {
        let bytes = fs::read(path).unwrap();
        fs::write(path, &bytes[..bytes.len() - 1]).unwrap();
    }
    let out = s.search(false);
    assert_eq!(matches(&out), ["README.md:1", "src/view.go:3"]);
    assert_eq!(
        fs::read(&commit_path).unwrap(),
        saved_commit,
        "the commit index was not rebuilt to its former bytes"
    );
    assert_eq!(
        fs::read(&tree_path).unwrap().len(),
        saved_tree.len(),
        "the tree snapshot was not rebuilt"
    );
}

/// With a read-only cache directory the search is correct and the cache
/// directory stays empty (asserted only where the process cannot write into
/// a mode 0500 directory).
fn unwritable_cache() {
    let mut s = Scenario::new("unwritableCache");
    s.checkout("app", &SMALL);
    s.age();
    fs::create_dir_all(s.cache()).unwrap();
    fs::set_permissions(s.cache(), fs::Permissions::from_mode(0o500)).unwrap();
    let probe = s.cache().join("probe");
    let writable = fs::write(&probe, "x").is_ok();
    if writable {
        fs::remove_file(&probe).unwrap();
    }
    let out = s.search(false);
    assert_eq!(matches(&out), ["README.md:1", "src/view.go:3"]);
    if !writable {
        assert!(
            s.cache_files().is_empty(),
            "an unwritable cache was written"
        );
    }
    fs::set_permissions(s.cache(), fs::Permissions::from_mode(0o700)).unwrap();
}

/// With an empty `PATH` a cold search is correct and writes nothing; after a
/// normal search built the index, a search with an empty `PATH` is correct
/// and writes nothing.
fn git_failure() {
    let mut s = Scenario::new("gitFailure");
    s.checkout("app", &SMALL);
    s.age();
    let out = s.search(true);
    assert_eq!(matches(&out), ["README.md:1", "src/view.go:3"]);
    assert!(s.cache_files().is_empty(), "a scan wrote the cache");
    s.search(false);
    let noted = s.cache_state();
    let out = s.search(true);
    assert_eq!(matches(&out), ["README.md:1", "src/view.go:3"]);
    assert_eq!(
        s.cache_state(),
        noted,
        "a search without git rewrote the cache"
    );
}

#[test]
fn the_harness_replays_every_required_path_of_the_model() {
    let bytes = fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join(MODEL)).unwrap();
    let source = String::from_utf8(bytes.clone()).unwrap();
    let names = required_paths(&source);
    assert!(!names.is_empty(), "{MODEL} declares no run");
    for name in &names {
        assert!(
            replay(name).is_some(),
            "the required path {name} of the model has no replay in the harness"
        );
    }
    let git = Command::new("git").arg("--version").output().unwrap();
    assert!(git.status.success(), "git --version failed");
    let version = Command::new(env!("CARGO_BIN_EXE_kogen-context"))
        .arg("version")
        .output()
        .unwrap();
    assert!(version.status.success(), "kogen-context version failed");
    // With `--nocapture` libtest's `test <name> ... ` prefix has no trailing
    // newline; end that line so the evidence line stands on its own.
    println!();
    println!(
        "evidence model={} git={} kogen-context={}",
        fnv1a(&bytes),
        String::from_utf8(git.stdout).unwrap().trim(),
        String::from_utf8(version.stdout).unwrap().trim()
    );
    for name in &names {
        let run = replay(name).unwrap();
        if let Err(payload) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(run)) {
            let message = if let Some(text) = payload.downcast_ref::<String>() {
                text.clone()
            } else if let Some(text) = payload.downcast_ref::<&str>() {
                (*text).to_owned()
            } else {
                "the replay panicked without a message".to_owned()
            };
            panic!("replay {name}: {message}");
        }
        println!("replayed {name}");
    }
}
