# Independent parts run side by side. Test workers are capped at 4 in vitest.config.ts.
.DEFAULT_GOAL := check-fast
MAKEFLAGS += --no-print-directory
NODE := node

.PHONY: check-fast check full site bench install build types lint shape text numbers unit coverage \
        duplication dist-fresh sizes site-build identity workflows planted releases \
        accessibility browser browsers fuzz bench-planted bench-reality bench-releases bench-yield bench-perf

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
	@$(MAKE) accessibility

# Adds what needs minutes: the browser on three screens, longer fuzzing, and T2 and T4.
full: check
	@$(MAKE) browser
	@$(MAKE) -j2 --output-sync=target fuzz bench-reality
	@$(MAKE) bench-yield

types:
	npx tsc -p tsconfig.json
	npx tsc -p tsconfig.core.json

lint:
	npx biome check .

shape:
	$(NODE) scripts/check-shape.ts

text:
	$(NODE) scripts/check-text.ts
	$(NODE) scripts/numbers.ts --check

# Fills the measured numbers of the documents from bench/results.
numbers:
	$(NODE) scripts/numbers.ts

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
	$(NODE) bench/t1/run.ts --check

releases:
	$(NODE) bench/t3/run.ts --check

# Every state of the pages on one screen, each read by axe. Also the same answer everywhere.
accessibility:
	npx playwright test --project=laptop --project=others

browser:
	npx playwright test

# The pages in WebKit and Firefox. Get them first: npx playwright install webkit firefox
# `make browsers BROWSER=webkit` runs only one of them.
BROWSER ?= *
browsers:
	UNDERFOOT_BROWSERS=all npx playwright test --project="$(BROWSER)-*" --timeout=60000

fuzz:
	FUZZ_RUNS=5000 npx vitest run fuzz --testTimeout=300000

site:
	npx vite

# Writes bench/results. One after the other, so that the timings mean something.
bench: bench-planted bench-releases bench-reality bench-yield bench-perf

bench-planted:
	$(NODE) bench/t1/run.ts

bench-releases:
	$(NODE) bench/t3/run.ts

bench-reality:
	$(NODE) bench/t2/run.ts

bench-yield:
	$(NODE) bench/t4/run.ts

bench-perf:
	$(NODE) bench/perf/run.ts
