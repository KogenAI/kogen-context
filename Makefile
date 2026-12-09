.PHONY: check

check:
	cargo fmt --all --check
	cargo clippy --locked --offline --all-targets -- -D warnings
	cargo test --locked --offline
	cargo build --locked --offline
