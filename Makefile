# Independent parts run side by side. Test workers are capped at 4 in vitest.config.ts.
.DEFAULT_GOAL := check-fast
MAKEFLAGS += --no-print-directory
NODE := node

.PHONY: check-fast check full site bench install build types lint shape text unit coverage \
        duplication dist-fresh sizes site-build identity workflows planted releases

install:
	npm ci --ignore-scripts --no-audit --no-fund
	git config core.hooksPath .githooks

check-fast:
	@$(MAKE) -j4 --output-sync=target types lint shape text unit

check:
	@$(MAKE) -j3 --output-sync=target types lint shape text duplication identity workflows
	@$(MAKE) -j2 --output-sync=target coverage site-build
	@$(MAKE) -j2 --output-sync=target planted releases
	@$(MAKE) --output-sync=target dist-fresh sizes

full: check

types:
	npx tsc -p tsconfig.json
	npx tsc -p tsconfig.core.json

lint:
	npx biome check .

shape:
	$(NODE) scripts/check-shape.ts

text:
	$(NODE) scripts/check-text.ts

unit:
	npx vitest run

coverage:
	npx vitest run --coverage

duplication:
	npx jscpd src site bench test scripts

identity:
	$(NODE) scripts/check-identity.mjs

workflows:
	@if command -v actionlint >/dev/null; then actionlint; else echo "actionlint is not installed, skipped"; fi
	@if command -v zizmor >/dev/null; then zizmor --offline --quiet .github action.yml; else echo "zizmor is not installed, skipped"; fi

build:
	$(NODE) scripts/build.ts

# The committed bundles must be what the source builds to.
dist-fresh: build
	@git diff --exit-code --stat -- dist || (echo "dist is stale: run make build and commit it" && exit 1)

sizes:
	$(NODE) scripts/check-sizes.ts

site-build:
	npx vite build

planted:
	@if [ -f bench/t1/run.ts ]; then $(NODE) bench/t1/run.ts --check; else echo "planted pairs: not built yet"; fi

releases:
	@if [ -f bench/t3/run.ts ]; then $(NODE) bench/t3/run.ts --check; else echo "real releases: not built yet"; fi

site:
	npx vite

bench:
	@echo "no measurements yet"
