module warm_reftable {
  var tip: int
  var observed: int
  var lookedUp: bool
  var warm: bool
  var searched: bool
  var gitCalls: int

  action init = all {
    tip' = 0, observed' = 0, lookedUp' = false,
    warm' = false, searched' = false, gitCalls' = 0,
  }
  action move = all {
    tip' = 1 - tip, observed' = observed, lookedUp' = false,
    warm' = false, searched' = false, gitCalls' = 0,
  }
  action populate = all {
    tip' = tip, observed' = observed, lookedUp' = lookedUp,
    warm' = true, searched' = false, gitCalls' = 0,
  }
  action lookup = all {
    tip' = tip, observed' = tip, lookedUp' = true,
    warm' = warm, searched' = false, gitCalls' = 0,
  }
  action search = all {
    warm, tip' = tip, observed' = tip, lookedUp' = true,
    warm' = warm, searched' = true, gitCalls' = 0,
  }
  action step = any { move, populate, lookup, search }
  val CurrentHead = lookedUp implies observed == tip
  val WarmWithoutGit = searched implies (warm and gitCalls == 0)
}
