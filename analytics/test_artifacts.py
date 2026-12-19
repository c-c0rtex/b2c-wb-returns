import argparse
import json
from pathlib import Path

DEFAULT_FILE = Path(__file__).resolve().parent.parent / "web" / "public" / "data" / "wb_insights.json"

def test_artifact_contract(data_file: Path = DEFAULT_FILE):
    assert data_file.exists(), f"{data_file} must exist"
    data = json.loads(data_file.read_text(encoding="utf-8"))
    assert data["overview"]["total_reviews"] == 27248
    assert data["overview"]["categories_count"] == 7
    assert len(data["categories"]) == 7
    assert len(data["defects"]) == 8
    assert len(data["sku_scoring"]["reliable_top"]) == 15
    assert len(data["nmf_topics"]) == 8
    for sku in data["sku_scoring"]["reliable_top"]:
        assert 0 <= sku["wilson_lb_pct"] <= sku["raw_neg_pct"] <= sku["wilson_ub_pct"] <= 100
    print("All artifact contract checks PASSED!")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--file", default=str(DEFAULT_FILE))
    args = p.parse_args()
    test_artifact_contract(Path(args.file))
