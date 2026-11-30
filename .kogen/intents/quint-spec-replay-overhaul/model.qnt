// The index and retrieval lifecycle of kogen-context search for one root of
// one Git checkout: the commit index and the tree snapshot of each exact
// revision in the per-user cache, the working tree, and the answer of a
// search. Each `run` below is a required path: the Rust replay harness
// replays every one of them against the real binary (see contract/README.md).
module lifecycle {
  pure val REVS: Set[str] = Set("r1", "r2")
  pure val CACHES: Set[str] = Set("writable", "unwritable", "none")
  pure val MAX_WT: int = 3

  // The revision HEAD names; the cache kind; whether `git` can run.
  var tip: str
  var cache: str
  var gitOk: bool
  // Index files by exact revision. Commit index: absent, valid or corrupt.
  // Tree snapshot: absent, complete, racy (made while files were recent) or
  // corrupt.
  var commitIdx: str -> str
  var snap: str -> str
  // Whether some working tree file is still within the racy window; the
  // number of working tree versions (edits and checkouts) so far.
  var recent: bool
  var wt: int
  // The last search: none (an action other than a search came after it),
  // indexed or scan; the revision and working tree version it answered from;
  // whether it published an index file.
  var outcome: str
  var answerRev: str
  var answerWt: int
  var wrote: bool

  action keepIdx = all { commitIdx' = commitIdx, snap' = snap }
  action settle = all { outcome' = "none", answerRev' = answerRev, answerWt' = answerWt, wrote' = false }
  action unchanged = all {
    tip' = tip, cache' = cache, gitOk' = gitOk, commitIdx' = commitIdx, snap' = snap,
    recent' = recent, wt' = wt, outcome' = outcome, answerRev' = answerRev,
    answerWt' = answerWt, wrote' = wrote,
  }

  action init = all {
    tip' = "r1",
    cache' = "writable",
    gitOk' = true,
    commitIdx' = REVS.mapBy(r => "absent"),
    snap' = REVS.mapBy(r => "absent"),
    recent' = false,
    wt' = 0,
    outcome' = "none",
    answerRev' = "r1",
    answerWt' = 0,
    wrote' = false,
  }

  // The working tree changes: an edit, an added or a deleted file.
  action editTree = all {
    wt < MAX_WT, wt' = wt + 1, recent' = true,
    tip' = tip, cache' = cache, gitOk' = gitOk, keepIdx, settle,
  }

  // HEAD moves to the other revision and the checkout changes.
  action switchRevision = all {
    wt < MAX_WT, wt' = wt + 1, recent' = true,
    tip' = if (tip == "r1") "r2" else "r1",
    cache' = cache, gitOk' = gitOk, keepIdx, settle,
  }

  // More than the racy window passes.
  action age = all {
    recent' = false, wt' = wt, tip' = tip, cache' = cache, gitOk' = gitOk, keepIdx, settle,
  }

  action corruptCommit(r: str): bool = all {
    commitIdx.get(r) == "valid",
    commitIdx' = commitIdx.set(r, "corrupt"), snap' = snap,
    recent' = recent, wt' = wt, tip' = tip, cache' = cache, gitOk' = gitOk, settle,
  }

  action corruptSnap(r: str): bool = all {
    snap.get(r) != "absent",
    snap' = snap.set(r, "corrupt"), commitIdx' = commitIdx,
    recent' = recent, wt' = wt, tip' = tip, cache' = cache, gitOk' = gitOk, settle,
  }

  // The cache directory is deleted.
  action deleteCache = all {
    commitIdx' = REVS.mapBy(r => "absent"), snap' = REVS.mapBy(r => "absent"),
    recent' = recent, wt' = wt, tip' = tip, cache' = cache, gitOk' = gitOk, settle,
  }

  action setCache(m: str): bool = all {
    cache' = m, gitOk' = gitOk, recent' = recent, wt' = wt, tip' = tip, keepIdx, settle,
  }

  action setGit(b: bool): bool = all {
    gitOk' = b, cache' = cache, recent' = recent, wt' = wt, tip' = tip, keepIdx, settle,
  }

  // A search of the root at HEAD. It uses the index only with a cache
  // directory, and builds a missing or invalid index only when `git` runs;
  // otherwise it scans every file. It publishes only into a writable cache.
  action search = {
    val cmOk = commitIdx.get(tip) == "valid"
    val state = snap.get(tip)
    val snapOk = state == "complete" or state == "racy"
    val rebuildSnap = not(snapOk) or (state == "racy" and not(recent))
    val canWrite = cache == "writable"
    val indexed = cache != "none" and (gitOk or (cmOk and snapOk))
    val buildSnap = indexed and gitOk and rebuildSnap
    val buildCommit = indexed and not(cmOk)
    all {
      outcome' = if (indexed) "indexed" else "scan",
      answerRev' = tip,
      answerWt' = wt,
      commitIdx' = if (buildCommit and canWrite) commitIdx.set(tip, "valid") else commitIdx,
      snap' = if (buildSnap and canWrite) snap.set(tip, if (recent) "racy" else "complete") else snap,
      wrote' = (canWrite and (buildCommit or buildSnap)),
      tip' = tip, cache' = cache, gitOk' = gitOk, recent' = recent, wt' = wt,
    }
  }

  action step = {
    nondet r = REVS.oneOf()
    nondet m = CACHES.oneOf()
    nondet b = Set(true, false).oneOf()
    any { editTree, switchRevision, age, corruptCommit(r), corruptSnap(r), deleteCache, setCache(m), setGit(b), search, search }
  }

  // A search answers from the exact revision HEAD names and the working tree
  // as it is, never from an earlier revision or working tree version.
  val AnswerScopedToExactRevision =
    outcome != "none" implies (answerRev == tip and answerWt == wt)
  val IndexedNeedsCache = outcome == "indexed" implies cache != "none"
  // Nothing is published without a writable cache, and a scan publishes nothing.
  val WritesNeedWritableCache = wrote implies cache == "writable"
  val ScansWriteNothing = outcome == "scan" implies not(wrote)
  // After an indexed search into a writable cache the exact revision's commit
  // index is valid, and a racy snapshot found once the window has passed is
  // replaced by a complete one.
  val PublishedIndexIsValid =
    (outcome == "indexed" and cache == "writable") implies commitIdx.get(answerRev) == "valid"
  val RacyReplacedOnceAged =
    (outcome == "indexed" and cache == "writable" and gitOk and not(recent))
      implies snap.get(answerRev) == "complete"

  run coldBuild = init.then(search).then(all {
    assert(outcome == "indexed" and wrote and commitIdx.get("r1") == "valid" and snap.get("r1") == "complete"),
    unchanged,
  })

  run warmReuse = init.then(search).then(search).then(all {
    assert(outcome == "indexed" and not(wrote)),
    unchanged,
  })

  run overlayEdits = init.then(search).then(editTree).then(search).then(all {
    assert(outcome == "indexed" and not(wrote) and answerWt == 1 and snap.get("r1") == "complete"),
    unchanged,
  })

  run revisionMove = init.then(search).then(switchRevision).then(search).then(all {
    assert(outcome == "indexed" and wrote and answerRev == "r2" and commitIdx.get("r1") == "valid"
      and commitIdx.get("r2") == "valid" and snap.get("r2") == "racy"),
    unchanged,
  })

  run racyRebuild = init.then(editTree).then(search).then(all {
    assert(snap.get("r1") == "racy" and wrote), unchanged,
  }).then(age).then(search).then(all {
    assert(snap.get("r1") == "complete" and wrote and commitIdx.get("r1") == "valid"), unchanged,
  }).then(search).then(all {
    assert(snap.get("r1") == "complete" and not(wrote)), unchanged,
  })

  run invalidRebuild = init.then(search).then(corruptCommit("r1")).then(corruptSnap("r1")).then(search).then(all {
    assert(outcome == "indexed" and wrote and commitIdx.get("r1") == "valid" and snap.get("r1") == "complete"),
    unchanged,
  })

  run unwritableCache = init.then(setCache("unwritable")).then(search).then(all {
    assert(outcome != "none" and not(wrote) and commitIdx.get("r1") == "absent" and snap.get("r1") == "absent"),
    unchanged,
  })

  run gitFailure = init.then(setGit(false)).then(search).then(all {
    assert(outcome == "scan" and not(wrote) and commitIdx.get("r1") == "absent"), unchanged,
  }).then(setGit(true)).then(search).then(setGit(false)).then(search).then(all {
    assert(outcome == "indexed" and not(wrote) and commitIdx.get("r1") == "valid"), unchanged,
  })
}
