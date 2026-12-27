.PHONY: deploy local deploy-dry-run

deploy:
	node scripts/local-release.ts web

local: deploy

deploy-dry-run:
	node scripts/local-release.ts web --dry-run
