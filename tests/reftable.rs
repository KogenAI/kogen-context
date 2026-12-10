//! Real reftable CLI regressions. The acceptance driver additionally observes
//! candidate selection to distinguish an index lookup from a silent full scan.

use std::fs;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

struct Fixture(PathBuf);

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn warm_reftable_search_matches_scan_without_starting_git() {
    for count in [10, 100] {
        let f = Fixture(
            std::env::temp_dir().join(format!("kogen-reftable-cli-{}-{count}", std::process::id())),
        );
        let _ = fs::remove_dir_all(&f.0);
        let root = f.0.join("checkout");
        let plain = f.0.join("plain");
        let blocked = f.0.join("blocked");
        for dir in [&root, &plain, &blocked] {
            fs::create_dir_all(dir).unwrap();
        }
        let git_command = || {
            let mut command = Command::new("git");
            command
                .args([
                    "-c",
                    "user.name=k",
                    "-c",
                    "user.email=k@example.invalid",
                    "-c",
                    "commit.gpgsign=false",
                ])
                .current_dir(&root)
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .env("GIT_CONFIG_GLOBAL", "/dev/null");
            command
        };
        let git = |args: &[&str]| {
            let out = git_command().args(args).output().unwrap();
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        git(&["init", "-q", "--ref-format=reftable"]);
        for i in 0..count {
            let text = if i == 0 {
                "needle here\n"
            } else {
                "unrelated data\n"
            };
            let name = format!("file-{i}.txt");
            fs::write(root.join(&name), text).unwrap();
            fs::write(plain.join(&name), text).unwrap();
        }
        git(&["add", "-A"]);
        git(&["commit", "-qm", "first"]);
        if count == 100 {
            // Resolve a symbolic HEAD whose target is beyond the first ref
            // block. Real Git supplies prefix compression and restart tables.
            git(&["config", "reftable.blockSize", "256"]);
            let id = git(&["rev-parse", "HEAD"]);
            let mut child = git_command()
                .args(["update-ref", "--stdin"])
                .stdin(Stdio::piped())
                .spawn()
                .unwrap();
            let mut input = child.stdin.take().unwrap();
            for n in 0..300 {
                writeln!(input, "update refs/heads/branch-{n:03} {id}").unwrap();
            }
            writeln!(input, "update refs/heads/zz-target {id}").unwrap();
            drop(input);
            assert!(child.wait().unwrap().success());
            git(&["symbolic-ref", "HEAD", "refs/heads/zz-target"]);
            git(&["pack-refs", "--all"]);
        }
        // Let the snapshot trust the committed files, outside its racy window.
        std::thread::sleep(Duration::from_millis(3200));
        let log = f.0.join("git-calls");
        fs::write(
            blocked.join("git"),
            "#!/bin/sh\nprintf 'git\\n' >> \"$GIT_CALL_LOG\"\nexit 127\n",
        )
        .unwrap();
        fs::set_permissions(blocked.join("git"), fs::Permissions::from_mode(0o755)).unwrap();
        let search = |dir: &std::path::Path, no_git: bool| {
            let mut command = Command::new(env!("CARGO_BIN_EXE_kogen-context"));
            command
                .args(["search"])
                .arg(dir)
                .arg("needle")
                .env("XDG_CACHE_HOME", f.0.join("cache"))
                .env("GIT_CALL_LOG", &log);
            if no_git {
                command.env("PATH", &blocked);
            }
            let out = command.output().unwrap();
            assert!(out.status.success());
            assert!(out.stderr.is_empty());
            out.stdout
        };
        let expected = search(&plain, true);
        assert_eq!(search(&root, false), expected);
        let commits = f.0.join("cache/kogen-context/index-v1/commits");
        assert_eq!(fs::read_dir(commits).unwrap().count(), 1);
        assert_eq!(search(&root, true), expected);
        assert!(!log.exists(), "warm search started Git");
    }
}
