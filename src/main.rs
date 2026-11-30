//! `kogen-context`: exact literal search and bounded reads inside one checkout.

mod index;
mod json;
mod rank;
mod request;

use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::process::ExitCode;

const USAGE: &str =
    "usage: kogen-context search ROOT LITERAL or kogen-context read ROOT PATH START END";
const HELP: &str = "usage:\n  kogen-context search ROOT LITERAL\n  kogen-context read ROOT PATH START END\n  kogen-context request\n  kogen-context version";
const MAX_MATCHES: usize = 100;
const MAX_READ_LINES: u128 = 200;
const MAX_TEXT_CHARS: usize = 500;

const READ_BLOCK: usize = 65_536;

/// Validate each block, retaining only an incomplete UTF-8 character for the next read.
fn read_utf8_blocks(reader: impl std::io::Read) -> Option<String> {
    read_utf8_checked(reader).ok()
}

/// Why a file's text could not be read.
#[derive(Debug)]
enum ReadFailure {
    /// The content is not valid UTF-8.
    NotText,
    /// Reading failed in the operating system.
    Io(std::io::Error),
}

/// Like `read_utf8_blocks`, but tells invalid content apart from an I/O error.
fn read_utf8_checked(mut reader: impl std::io::Read) -> Result<String, ReadFailure> {
    let mut text = String::new();
    let mut buffer = [0u8; READ_BLOCK + 3];
    let mut pending = 0;
    loop {
        let count = match reader.read(&mut buffer[pending..pending + READ_BLOCK]) {
            Ok(0) => {
                return if pending == 0 {
                    Ok(text)
                } else {
                    Err(ReadFailure::NotText)
                };
            }
            Ok(count) => count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(ReadFailure::Io(error)),
        };
        let end = pending + count;
        match std::str::from_utf8(&buffer[..end]) {
            Ok(valid) => {
                text.push_str(valid);
                pending = 0;
            }
            Err(error) => {
                if error.error_len().is_some() {
                    return Err(ReadFailure::NotText);
                }
                let valid_end = error.valid_up_to();
                text.push_str(std::str::from_utf8(&buffer[..valid_end]).unwrap());
                buffer.copy_within(valid_end..end, 0);
                pending = end - valid_end;
            }
        }
    }
}

#[derive(Debug)]
struct Refusal {
    code: &'static str,
    message: String,
}

impl Refusal {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Refusal {
            code,
            message: message.into(),
        }
    }

    fn exit_status(&self) -> u8 {
        if self.code == "usage" { 2 } else { 1 }
    }
}

fn main() -> ExitCode {
    let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    if args.len() == 1 && args[0] == "request" {
        return request::serve_stdin();
    }
    let result = if args.len() == 1 && args[0] == "version" {
        Ok(version_line())
    } else if args.len() == 1 && (args[0] == "--help" || args[0] == "-h" || args[0] == "help") {
        Ok(HELP.to_string())
    } else {
        run(&args)
    };
    let result = result.and_then(|output| {
        if write_line(&output) {
            Ok(())
        } else {
            Err(Refusal::new(
                "output_failed",
                "cannot write to standard output",
            ))
        }
    });
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(refusal) => {
            // A failed write to stderr is ignored; `eprintln!` would panic.
            let _ = writeln!(
                std::io::stderr(),
                "{{\"error\":{{\"code\":{},\"message\":{}}}}}",
                json_string(refusal.code),
                json_string(&refusal.message)
            );
            ExitCode::from(refusal.exit_status())
        }
    }
}

/// Writes `text` and a final `\n` to standard output and flushes; false when
/// any of the three fails. Unlike `println!`, a failed write never panics.
pub(crate) fn write_line(text: &str) -> bool {
    let mut out = std::io::stdout().lock();
    out.write_all(text.as_bytes()).is_ok() && out.write_all(b"\n").is_ok() && out.flush().is_ok()
}

/// The `version` line: the release tag and commit when both were set at compile time.
fn version_line() -> String {
    let version = env!("CARGO_PKG_VERSION");
    match (
        option_env!("KOGEN_CONTEXT_RELEASE_TAG"),
        option_env!("KOGEN_CONTEXT_RELEASE_COMMIT"),
    ) {
        (Some(tag), Some(commit)) if !tag.is_empty() && !commit.is_empty() => {
            format!("kogen-context {version} (tag {tag}, commit {commit})")
        }
        _ => format!("kogen-context {version} (development build)"),
    }
}

fn run(args: &[std::ffi::OsString]) -> Result<String, Refusal> {
    let usage = || Refusal::new("usage", USAGE);
    match args.first().and_then(|a| a.to_str()) {
        Some("search") if args.len() == 3 => {
            let Some(literal) = args[2].to_str() else {
                return Err(Refusal::new(
                    "usage",
                    "the search literal is not valid UTF-8",
                ));
            };
            if literal.is_empty() {
                return Err(Refusal::new(
                    "usage",
                    "the search literal must not be empty",
                ));
            }
            search(Path::new(&args[1]), literal)
        }
        Some("read") if args.len() == 5 => {
            let Some(path) = args[2].to_str() else {
                return Err(Refusal::new("usage", "the read path is not valid UTF-8"));
            };
            read(
                Path::new(&args[1]),
                path,
                &args[3].to_string_lossy(),
                &args[4].to_string_lossy(),
            )
        }
        Some("search") => Err(Refusal::new("usage", "search expects 2 arguments")),
        Some("read") => Err(Refusal::new("usage", "read expects 4 arguments")),
        Some("request" | "version" | "help" | "--help" | "-h") => Err(usage()),
        _ => match args.first() {
            None => Err(usage()),
            Some(word) => Err(Refusal::new(
                "usage",
                format!("unknown command: {}; {USAGE}", word.to_string_lossy()),
            )),
        },
    }
}

/// JSON string literal, byte-identical to JavaScript `JSON.stringify`.
fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\t' => out.push_str("\\t"),
            '\n' => out.push_str("\\n"),
            '\u{c}' => out.push_str("\\f"),
            '\r' => out.push_str("\\r"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Splits content into lines: on `\n`, without a `\r` before it and without
/// an extra line after a final `\n`.
fn split_lines(content: &str) -> Vec<&str> {
    content
        .split_inclusive('\n')
        .map(|line| match line.strip_suffix('\n') {
            Some(line) => line.strip_suffix('\r').unwrap_or(line),
            None => line,
        })
        .collect()
}

/// The first `max_chars` characters of a line.
fn clip(line: &str, max_chars: usize) -> &str {
    match line.char_indices().nth(max_chars) {
        Some((end, _)) => &line[..end],
        None => line,
    }
}

/// The lines of `content` that contain `literal`, as their 1-based numbers
/// and texts: exactly the lines of `split_lines(content)` for which
/// `line.find(literal)` is `Some`. It jumps from one occurrence of the literal
/// in the whole content to the next, so lines without one are never split.
pub(crate) fn matching_lines<'a>(content: &'a str, literal: &str) -> Vec<(usize, &'a str)> {
    let mut found = Vec::new();
    let (mut pos, mut number) = (0, 0);
    while pos < content.len() {
        let Some(at) = content[pos..].find(literal).map(|i| pos + i) else {
            break;
        };
        // The line that holds the occurrence starts after the last newline
        // before it; the lines in between hold no occurrence.
        let start = content[pos..at].rfind('\n').map_or(pos, |i| pos + i + 1);
        number += content[pos..start].matches('\n').count() + 1;
        let end = content[start..]
            .find('\n')
            .map_or(content.len(), |i| start + i + 1);
        let line = split_lines(&content[start..end])[0];
        if line.contains(literal) {
            found.push((number, line));
        }
        pos = end;
    }
    found
}

/// The first `count` lines of `content`, as `split_lines` gives them.
pub(crate) fn first_lines(content: &str, count: usize) -> Vec<&str> {
    let end = content
        .split_inclusive('\n')
        .take(count)
        .map(str::len)
        .sum();
    split_lines(&content[..end])
}

/// 1-based character column of the first occurrence of `literal` in `line`.
fn column_of(line: &str, literal: &str) -> Option<usize> {
    line.find(literal)
        .map(|byte| line[..byte].chars().count() + 1)
}

fn checkout_root(root: &Path) -> Result<PathBuf, Refusal> {
    let not_directory = || {
        Refusal::new(
            "root_not_directory",
            format!("checkout root is not a directory: {}", root.display()),
        )
    };
    if !fs::metadata(root).map(|m| m.is_dir()).unwrap_or(false) {
        return Err(not_directory());
    }
    fs::canonicalize(root).map_err(|_| not_directory())
}

fn relative_string(path: &Path) -> String {
    path.components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// Every regular file under `root` that `search` considers, relative to
/// `root`, in bytewise path order, with the `lstat` of its directory entry
/// when `with_meta` is set.
pub(crate) fn walk_files(root: &Path, with_meta: bool) -> Vec<(String, Option<fs::Metadata>)> {
    walk_files_inner(root, with_meta, false).unwrap()
}

fn walk_files_inner(
    root: &Path,
    with_meta: bool,
    strict: bool,
) -> Result<Vec<(String, Option<fs::Metadata>)>, Refusal> {
    let mut files = Vec::new();
    let mut pending: Vec<(PathBuf, String)> = vec![(root.to_path_buf(), String::new())];
    while let Some((dir, prefix)) = pending.pop() {
        let error = |error| {
            Refusal::new(
                "io_error",
                format!("cannot enumerate directory: {}: {error}", dir.display()),
            )
        };
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(err) if strict => return Err(error(err)),
            Err(_) => continue,
        };
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(err) if strict => return Err(error(err)),
                Err(_) => continue,
            };
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let rel = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{prefix}/{name}")
            };
            if kind.is_dir() {
                if name != ".git" {
                    pending.push((entry.path(), rel));
                }
            } else if kind.is_file() && name != ".git" {
                let meta = if with_meta {
                    entry.metadata().ok()
                } else {
                    None
                };
                files.push((rel, meta));
            }
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(files)
}

/// Repo-relative paths of every regular file that a search of `literal`
/// under the canonical `root` must read: all of them, less the files that
/// the index shows cannot match.
pub(crate) fn files_to_search(root: &Path, literal: &str) -> Vec<String> {
    files_to_search_inner(root, literal, false).unwrap()
}

fn files_to_search_inner(root: &Path, literal: &str, strict: bool) -> Result<Vec<String>, Refusal> {
    let overlay = index::open(root, literal);
    let files = walk_files_inner(root, overlay.is_some(), strict)?;
    Ok(files
        .into_iter()
        .filter(|(rel, meta)| {
            !overlay
                .as_ref()
                .is_some_and(|overlay| meta.as_ref().is_some_and(|m| overlay.skips(rel, m)))
        })
        .map(|(rel, _)| rel)
        .collect())
}

/// The first `max_matches` matching lines as JSON objects, and whether more
/// matching lines exist.
fn find_matches(
    root: &Path,
    literal: &str,
    max_matches: usize,
    max_chars: usize,
) -> Result<(Vec<String>, bool), Refusal> {
    find_matches_inner(root, literal, max_matches, max_chars, false)
}

fn find_matches_inner(
    root: &Path,
    literal: &str,
    max_matches: usize,
    max_chars: usize,
    strict: bool,
) -> Result<(Vec<String>, bool), Refusal> {
    let root = checkout_root(root)?;
    let mut matches = Vec::new();
    let mut truncated = false;
    'files: for rel in files_to_search_inner(&root, literal, strict)? {
        let Some(content) = fs::File::open(root.join(&rel))
            .ok()
            .and_then(read_utf8_blocks)
        else {
            continue;
        };
        for (number, line) in matching_lines(&content, literal) {
            let Some(column) = column_of(line, literal) else {
                continue;
            };
            if matches.len() == max_matches {
                truncated = true;
                break 'files;
            }
            matches.push(format!(
                "{{\"path\":{},\"line\":{},\"column\":{},\"text\":{}}}",
                json_string(&rel),
                number,
                column,
                json_string(clip(line, max_chars))
            ));
        }
    }
    Ok((matches, truncated))
}

fn search(root: &Path, literal: &str) -> Result<String, Refusal> {
    let (matches, truncated) =
        find_matches_inner(root, literal, MAX_MATCHES, MAX_TEXT_CHARS, true)?;
    Ok(format!(
        "{{\"query\":{},\"matches\":[{}],\"truncated\":{}}}",
        json_string(literal),
        matches.join(","),
        truncated
    ))
}

/// A positive decimal integer; values beyond `u128` saturate.
fn parse_line_number(s: &str) -> Option<u128> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let n = s.parse::<u128>().unwrap_or(u128::MAX);
    (n > 0).then_some(n)
}

fn validate_range(start: &str, end: &str) -> Result<(u128, u128), Refusal> {
    let Some(start_n) = parse_line_number(start) else {
        return Err(Refusal::new(
            "invalid_range",
            "start must be a positive integer",
        ));
    };
    let Some(end_n) = parse_line_number(end) else {
        return Err(Refusal::new(
            "invalid_range",
            "end must be a positive integer",
        ));
    };
    check_range(start_n, end_n, MAX_READ_LINES)?;
    Ok((start_n, end_n))
}

/// The range must be ordered and span at most `max_lines` lines.
fn check_range(start: u128, end: u128, max_lines: u128) -> Result<(), Refusal> {
    if start > end {
        return Err(Refusal::new(
            "invalid_range",
            format!("start line {start} is after end line {end}"),
        ));
    }
    if end - start >= max_lines {
        return Err(Refusal::new(
            "invalid_range",
            format!("line range {start}-{end} exceeds the {max_lines}-line read limit"),
        ));
    }
    Ok(())
}

/// Whether `path` stays inside its root when resolved lexically.
fn escapes_lexically(path: &Path) -> bool {
    if path.is_absolute() {
        return true;
    }
    let mut depth = 0usize;
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if depth == 0 {
                    return true;
                }
                depth -= 1;
            }
            Component::Normal(_) => depth += 1,
            Component::RootDir | Component::Prefix(_) => return true,
        }
    }
    false
}

/// The lines of a read, as JSON objects, and the file they come from.
struct ReadLines {
    path: String,
    total: usize,
    lines: Vec<String>,
}

/// A read whose range already passed `check_range`.
fn read_lines(
    root: &Path,
    path: &str,
    start: u128,
    end: u128,
    max_chars: usize,
) -> Result<ReadLines, Refusal> {
    let root = checkout_root(root)?;
    let outside = || {
        Refusal::new(
            "path_outside_root",
            format!("path escapes the checkout root: {path}"),
        )
    };
    if escapes_lexically(Path::new(path)) {
        return Err(outside());
    }
    let resolved = fs::canonicalize(root.join(path))
        .map_err(|_| Refusal::new("not_found", format!("file not found: {path}")))?;
    let Ok(relative) = resolved.strip_prefix(&root) else {
        return Err(outside());
    };
    if !fs::metadata(&resolved)
        .map(|m| m.is_file())
        .unwrap_or(false)
    {
        return Err(Refusal::new(
            "not_a_file",
            format!("not a regular file: {path}"),
        ));
    }
    let io_error = |error: std::io::Error| {
        Refusal::new("io_error", format!("cannot read file: {path}: {error}"))
    };
    let file = fs::File::open(&resolved).map_err(io_error)?;
    let content = read_utf8_checked(file).map_err(|failure| match failure {
        ReadFailure::NotText => Refusal::new("not_text", format!("file is not UTF-8 text: {path}")),
        ReadFailure::Io(error) => io_error(error),
    })?;
    let lines = split_lines(&content);
    let total = lines.len();
    if end > total as u128 {
        return Err(Refusal::new(
            "invalid_range",
            format!("line range {start}-{end} exceeds the file's line count {total}"),
        ));
    }
    let (start_index, end_index) = (start as usize, end as usize);
    let selected: Vec<String> = (start_index..=end_index)
        .map(|number| {
            format!(
                "{{\"line\":{},\"text\":{}}}",
                number,
                json_string(clip(lines[number - 1], max_chars))
            )
        })
        .collect();
    Ok(ReadLines {
        path: relative_string(relative),
        total,
        lines: selected,
    })
}

fn read(root: &Path, path: &str, start: &str, end: &str) -> Result<String, Refusal> {
    let (start, end) = validate_range(start, end)?;
    let read = read_lines(root, path, start, end, MAX_TEXT_CHARS)?;
    Ok(format!(
        "{{\"path\":{},\"start\":{},\"end\":{},\"total_lines\":{},\"lines\":[{}]}}",
        json_string(&read.path),
        start,
        end,
        read.total,
        read.lines.join(",")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_lines() {
        assert!(split_lines("").is_empty());
        assert_eq!(split_lines("abc"), ["abc"]);
        assert_eq!(split_lines("abc\n"), ["abc"]);
        assert_eq!(split_lines("a\r\nb\r\n"), ["a", "b"]);
        assert_eq!(split_lines("a\n\nb"), ["a", "", "b"]);
        assert_eq!(split_lines("\n"), [""]);
        assert_eq!(split_lines("a\r"), ["a\r"]);
        assert_eq!(split_lines("a\r\nb\r"), ["a", "b\r"]);
        assert_eq!(split_lines("a\r\r\n"), ["a\r"]);
    }

    /// The lines with the literal by the definition: every line of
    /// `split_lines`, tested one by one.
    fn naive_matching_lines<'a>(content: &'a str, literal: &str) -> Vec<(usize, &'a str)> {
        split_lines(content)
            .into_iter()
            .enumerate()
            .filter(|(_, line)| line.contains(literal))
            .map(|(index, line)| (index + 1, line))
            .collect()
    }

    #[test]
    fn matching_lines_are_those_of_a_line_by_line_search() {
        let contents = [
            "",
            "\n",
            "\n\n\n",
            "abc",
            "abc\n",
            "x\nabc\ny\nabcabc\nz",
            "abc\r\nabc\r\n",
            "a\r\r\nabc\r",
            "ab\nc\nabc\nab\r\nc",
            "abc\n\nabc\n\n\nabc",
            "é abc é\nabç\nabc\n",
            "no match here\nnor here\n",
            "\r\n\r\nabc",
        ];
        for content in contents {
            for literal in [
                "abc", "a", "ab", "c", "\n", "\r", "c\n", "b\nc", "\nabc", "abc\r", "é", "zz",
            ] {
                assert_eq!(
                    matching_lines(content, literal),
                    naive_matching_lines(content, literal),
                    "{content:?} {literal:?}"
                );
            }
        }
    }

    #[test]
    fn first_lines_are_those_of_split_lines() {
        for content in ["", "a", "a\n", "a\r\nb\nc\r\nd\ne\nf\ng"] {
            for count in 0..8 {
                let all = split_lines(content);
                assert_eq!(
                    first_lines(content, count),
                    all[..count.min(all.len())],
                    "{content:?} {count}"
                );
            }
        }
    }

    struct CountingReader<R> {
        inner: R,
        bytes_read: usize,
    }

    impl<R: std::io::Read> std::io::Read for CountingReader<R> {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            let count = self.inner.read(buffer)?;
            self.bytes_read += count;
            Ok(count)
        }
    }

    #[test]
    fn reads_text_blocks_stops_at_the_first_invalid_block() {
        use std::io::Read;
        let mut reader = CountingReader {
            inner: std::io::repeat(0xff).take(10_485_760),
            bytes_read: 0,
        };
        assert_eq!(read_utf8_blocks(&mut reader), None);
        assert!(reader.bytes_read <= 65_536);
    }

    #[test]
    fn reads_text_blocks_finds_an_invalid_byte_in_a_later_block() {
        use std::io::Read;
        let mut reader = CountingReader {
            inner: std::io::repeat(b'a')
                .take(100_000)
                .chain(std::io::Cursor::new([0xff]))
                .chain(std::io::repeat(b'a').take(196_608 - 100_001)),
            bytes_read: 0,
        };
        assert_eq!(read_utf8_blocks(&mut reader), None);
        assert!(reader.bytes_read <= 131_072);
    }

    #[test]
    fn reads_text_blocks_accepts_a_character_across_a_block_boundary() {
        let expected = format!("{}ébc", "a".repeat(65_535));
        let mut reader = CountingReader {
            inner: std::io::Cursor::new(expected.as_bytes()),
            bytes_read: 0,
        };
        assert_eq!(read_utf8_blocks(&mut reader), Some(expected.clone()));
        assert_eq!(reader.bytes_read, expected.len());
    }

    #[test]
    fn reads_text_blocks_accepts_a_four_byte_character_split_after_each_of_its_first_three_bytes() {
        // The text starts with a four-byte character so that the first block also
        // begins with a byte of a four-byte character.
        for kept in 1..=3 {
            let filler = READ_BLOCK - kept - 4;
            let expected = format!("😀{}😀bc", "a".repeat(filler));
            assert_eq!(expected.as_bytes()[READ_BLOCK - kept], 0xf0);
            let mut reader = CountingReader {
                inner: std::io::Cursor::new(expected.as_bytes()),
                bytes_read: 0,
            };
            assert_eq!(
                read_utf8_blocks(&mut reader),
                Some(expected.clone()),
                "split after {kept} bytes"
            );
            assert_eq!(reader.bytes_read, expected.len());
        }
    }

    #[test]
    fn reads_text_blocks_refuses_an_incomplete_final_character() {
        let mut reader = CountingReader {
            inner: std::io::Cursor::new(b"abc\xc3"),
            bytes_read: 0,
        };
        assert_eq!(read_utf8_blocks(&mut reader), None);
        assert_eq!(reader.bytes_read, 4);
    }

    #[test]
    fn reads_text_blocks_retries_interrupted_reads() {
        struct InterruptedReader {
            calls: usize,
        }
        impl std::io::Read for InterruptedReader {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                self.calls += 1;
                match self.calls {
                    1 | 3 => Err(std::io::ErrorKind::Interrupted.into()),
                    2 => {
                        buffer[0] = 0xc3;
                        Ok(1)
                    }
                    4 => {
                        buffer[0] = 0xa9;
                        Ok(1)
                    }
                    _ => Ok(0),
                }
            }
        }
        let mut reader = CountingReader {
            inner: InterruptedReader { calls: 0 },
            bytes_read: 0,
        };
        assert_eq!(read_utf8_blocks(&mut reader), Some("é".to_owned()));
        assert_eq!(reader.bytes_read, 2);
    }

    #[test]
    fn reads_text_blocks_gives_nothing_when_the_read_fails() {
        struct Fails;
        impl std::io::Read for Fails {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(std::io::Error::other("read failed"))
            }
        }
        use std::io::Read;
        let mut reader = CountingReader {
            inner: std::io::repeat(b'a').take(1_000).chain(Fails),
            bytes_read: 0,
        };
        assert_eq!(read_utf8_blocks(&mut reader), None);
        assert_eq!(reader.bytes_read, 1_000);
    }

    #[test]
    fn clips_to_500_characters() {
        let exact = "y".repeat(500);
        assert_eq!(clip(&exact, MAX_TEXT_CHARS), exact);
        let wide = "é".repeat(501);
        assert_eq!(clip(&wide, MAX_TEXT_CHARS), "é".repeat(500));
        assert_eq!(clip("abcdef", 5), "abcde");
        assert_eq!(clip("abcdef", 6), "abcdef");
        assert_eq!(clip("abcdef", 1), "a");
    }

    #[test]
    fn column_counts_characters() {
        assert_eq!(column_of("Café: call x, x", "x"), Some(12));
        assert_eq!(column_of("abc", "d"), None);
    }

    #[test]
    fn escapes_json_like_javascript() {
        assert_eq!(
            json_string("a\"b\\c/é\u{8}\t\n\u{c}\r\u{1}\u{1f}"),
            "\"a\\\"b\\\\c/é\\b\\t\\n\\f\\r\\u0001\\u001f\""
        );
    }

    #[test]
    fn validates_ranges_in_order() {
        let message = |s: &str, e: &str| validate_range(s, e).err().map(|r| r.message);
        assert_eq!(validate_range("1", "200").ok(), Some((1, 200)));
        assert_eq!(
            message("0", "2").as_deref(),
            Some("start must be a positive integer")
        );
        assert_eq!(
            message("x", "2").as_deref(),
            Some("start must be a positive integer")
        );
        assert_eq!(
            message("1.5", "2").as_deref(),
            Some("start must be a positive integer")
        );
        assert_eq!(
            message("1", "0").as_deref(),
            Some("end must be a positive integer")
        );
        assert_eq!(
            message("1", "x").as_deref(),
            Some("end must be a positive integer")
        );
        assert_eq!(
            message("1", "1.5").as_deref(),
            Some("end must be a positive integer")
        );
        assert_eq!(
            message("0", "0").as_deref(),
            Some("start must be a positive integer")
        );
        assert_eq!(
            message("3", "2").as_deref(),
            Some("start line 3 is after end line 2")
        );
        assert_eq!(
            message("1", "201").as_deref(),
            Some("line range 1-201 exceeds the 200-line read limit")
        );
        assert!(validate_range("51", "250").is_ok());
    }

    #[test]
    fn detects_lexical_escape() {
        for escaping in ["../a", "a/../../b", "/etc/hostname", ".."] {
            assert!(escapes_lexically(Path::new(escaping)), "{escaping}");
        }
        for inside in ["a", "./a/../b", "a/b/../c", "", "."] {
            assert!(!escapes_lexically(Path::new(inside)), "{inside}");
        }
    }
}
