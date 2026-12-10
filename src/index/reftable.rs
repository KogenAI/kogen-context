//! Read-only reference lookup using Git's reftable encoding. Reflog and
//! object-index blocks are not needed to resolve HEAD.

use std::fs;
use std::path::Path;

use super::MAX_REF_HOPS;

enum Value {
    Deleted,
    Id(String),
    Symbolic(Vec<u8>),
}

struct Stack(Vec<Vec<u8>>);

impl Stack {
    fn open(dir: &Path) -> Option<Self> {
        // A compactor may remove a table between reading tables.list and
        // opening it. Retry the snapshot, never use an incomplete stack.
        for _ in 0..3 {
            let list = fs::read_to_string(dir.join("tables.list")).ok()?;
            let tables: Result<Vec<_>, _> =
                list.lines().map(|name| fs::read(dir.join(name))).collect();
            if let Ok(tables) = tables {
                return Some(Self(tables));
            }
        }
        None
    }

    fn lookup(&self, name: &[u8]) -> Option<Option<Value>> {
        for table in self.0.iter().rev() {
            if let Some(value) = lookup(table, name)? {
                return Some(Some(value));
            }
        }
        Some(None)
    }
}

pub(super) fn head(git_dir: &Path, common: &Path) -> Option<String> {
    let shared = Stack::open(&common.join("reftable"))?;
    let local = if git_dir != common {
        Some(Stack::open(&git_dir.join("reftable"))?)
    } else {
        None
    };
    let mut name = b"HEAD".to_vec();
    for _ in 0..=MAX_REF_HOPS {
        // HEAD and other per-worktree refs belong to the worktree stack.
        let private = !name.starts_with(b"refs/")
            || name.starts_with(b"refs/bisect/")
            || name.starts_with(b"refs/worktree/")
            || name.starts_with(b"refs/rewritten/");
        let stack = if private {
            local.as_ref().unwrap_or(&shared)
        } else {
            &shared
        };
        match stack.lookup(&name)?? {
            Value::Deleted => return None,
            Value::Id(id) => return Some(id),
            Value::Symbolic(target) => name = target,
        }
    }
    None
}

fn number(bytes: &[u8]) -> Option<usize> {
    bytes
        .iter()
        .try_fold(0usize, |n, b| n.checked_mul(256)?.checked_add(*b as usize))
}

fn take<'a>(input: &mut &'a [u8], len: usize) -> Option<&'a [u8]> {
    let value = input.get(..len)?;
    *input = &input[len..];
    Some(value)
}

fn varint(input: &mut &[u8]) -> Option<usize> {
    let mut byte = take(input, 1)?[0];
    let mut value = (byte & 0x7f) as usize;
    while byte & 0x80 != 0 {
        byte = take(input, 1)?[0];
        value = value
            .checked_add(1)?
            .checked_mul(128)?
            .checked_add((byte & 0x7f) as usize)?;
    }
    Some(value)
}

// Outer None means an unreadable table; inner None means the key is absent.
// A deletion is a value so that an older table cannot resurrect the ref.
fn lookup(table: &[u8], wanted: &[u8]) -> Option<Option<Value>> {
    if table.get(..4)? != b"REFT" {
        return None;
    }
    let (header, hash) = match *table.get(4)? {
        1 => (24, 20),
        2 => match table.get(24..28)? {
            b"sha1" => (28, 20),
            b"s256" => (28, 32),
            _ => return None,
        },
        _ => return None,
    };
    let alignment = number(table.get(5..8)?)?;
    // The footer repeats the header and contains section offsets and CRC32.
    let footer = table.len().checked_sub(header + 44)?;
    let mut base = 0usize;
    let mut pos = header;
    while pos < footer && *table.get(pos)? == b'r' {
        let len = number(table.get(pos + 1..pos + 4)?)?;
        let end = base.checked_add(len)?;
        if end > footer || end < pos + 6 {
            return None;
        }
        let restarts = number(table.get(end - 2..end)?)?;
        let records_end = end.checked_sub(restarts.checked_mul(3)?.checked_add(2)?)?;
        let mut records = table.get(pos + 4..records_end)?;
        let mut name = Vec::new();
        while !records.is_empty() {
            let prefix = varint(&mut records)?;
            let suffix_type = varint(&mut records)?;
            let suffix = take(&mut records, suffix_type >> 3)?;
            if prefix > name.len() {
                return None;
            }
            name.truncate(prefix);
            name.extend_from_slice(suffix);
            let _update_delta = varint(&mut records)?;
            let value = match suffix_type & 7 {
                0 => Value::Deleted,
                kind @ (1 | 2) => {
                    let id = take(&mut records, hash)?;
                    let text = id.iter().map(|b| format!("{b:02x}")).collect();
                    if kind == 2 {
                        take(&mut records, hash)?;
                    }
                    Value::Id(text)
                }
                3 => {
                    let len = varint(&mut records)?;
                    Value::Symbolic(take(&mut records, len)?.to_vec())
                }
                _ => return None,
            };
            if name == wanted {
                return Some(Some(value));
            }
            if name.as_slice() > wanted {
                return Some(None);
            }
        }
        // First block lengths include the file header; later lengths do not.
        // Padding is optional on the last ref block, so stop if the next
        // section begins immediately, otherwise honor the declared alignment.
        base = if alignment != 0 && table.get(end) == Some(&0) {
            end.checked_add(alignment - 1)? / alignment * alignment
        } else {
            end
        };
        pos = base;
    }
    Some(None)
}
