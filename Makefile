.PHONY: check

check:
	@sh scripts/check.sh \
		'cargo fmt --all --check' \
		'cargo clippy --locked --offline --all-targets -- -D warnings' \
		'cargo test --locked --offline' \
		'cargo build --locked --offline'
