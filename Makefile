.PHONY: analyze test build dev docker

analyze:
	cd analytics && .venv/bin/python build_artifacts.py --input ../data/wb_reviews.csv --output ../web/public/data

test:
	cd analytics && .venv/bin/python test_artifacts.py

build:
	cd web && npm run build

dev:
	cd web && npm run dev

docker:
	docker compose up --build
