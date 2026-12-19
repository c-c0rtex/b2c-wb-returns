import argparse
import json
import re
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import NMF

DEFECT_SPECS = [
    {
        "id": "packaging_damage",
        "label": "Упаковка и доставка",
        "short": "Упаковка",
        "fix_action": "Усилить тару (пупырка/гофрокороб, контроль пломбы)",
        "fix_cost_hint": "15–35 ₽/ед.",
        "avoidable_share": 0.75,
        "return_multiplier": 0.45,
        "pattern": r"(?:упаковк|коробк|помят|разбит|протек|пролил|вскрыт|порван.*пакет|грязн|заляпан|футбол|пупырк|сломан.*крышк)",
    },
    {
        "id": "defect_quality",
        "label": "Технический брак и поломки",
        "short": "Брак",
        "fix_action": "Входной ОТК партии + выборочный стресс-тест перед отгрузкой",
        "fix_cost_hint": "ОТК партии",
        "avoidable_share": 0.70,
        "return_multiplier": 0.85,
        "pattern": r"(?:брак|сломал|не работает|перестал|отвалил|порвал|разошл.*шв|тресн|крив|поцарап|дефект|дырк|торчат нитк|отклеил|не включа|глюч|шумит|не заряж)",
    },
    {
        "id": "return_pvz_friction",
        "label": "Трение с возвратом и ПВЗ",
        "short": "Возврат/ПВЗ",
        "fix_action": "Ускорить автоодобрение заявок по браку + чек-лист проверки на ПВЗ",
        "fix_cost_hint": "Регламент / SLA",
        "avoidable_share": 0.60,
        "return_multiplier": 0.90,
        "pattern": r"(?:возврат|отказ|пвз|не приняли|платный возврат|списали за возврат|вернуть деньги|заявк.*отклон)",
    },
    {
        "id": "size_fit_mismatch",
        "label": "Несоответствие размера / посадки",
        "short": "Размер",
        "fix_action": "Обновить размерную сетку по реальным замерам (см) + инфографика «маломерит»",
        "fix_cost_hint": "Контент 1 раз",
        "avoidable_share": 0.65,
        "return_multiplier": 0.80,
        "pattern": r"(?:маломер|большемер|не подош.*размер|размер.*не соотв|тесн|жм[её]т|узки|велик[иоа]|мал[ыоа]\b|коротк|длинн|сетк.*размер|на размер больше|на размер меньше|перезаказ)",
    },
    {
        "id": "mismatch_listing",
        "label": "Расхождение с карточкой / фото",
        "short": "Карточка",
        "fix_action": "Честные фото без пересвета + точные характеристики без завышений",
        "fix_cost_hint": "Контент 1 раз",
        "avoidable_share": 0.80,
        "return_multiplier": 0.65,
        "pattern": r"(?:не соответствует|на фото|описани|ожидал.*друг|совсем не|цвет.*отлича|выглядит.*дешев|обман|вводят в заблужд)",
    },
    {
        "id": "expiry_smell_allergy",
        "label": "Запах, срок годности, свежесть",
        "short": "Запах/срок",
        "fix_action": "FEFO-контроль партий на складе + герметичная запайка",
        "fix_cost_hint": "Склад / тара",
        "avoidable_share": 0.65,
        "return_multiplier": 0.55,
        "pattern": r"(?:просроч|срок годност|воня|запах|аллерг|раздражен|испорч|плесен|прогорк|сухой|высох|просрочен)",
    },
    {
        "id": "wrong_item_missing",
        "label": "Недокомплект и пересорт",
        "short": "Пересорт",
        "fix_action": "Штрихкодирование и весовой контроль комплектации на фулфилменте",
        "fix_cost_hint": "Весовой контроль",
        "avoidable_share": 0.90,
        "return_multiplier": 0.95,
        "pattern": r"(?:прислали не то|другой цвет|другой товар|не тот|перепутал|не хватает|недокомплект|нет в комплекте|не положил|отсутств.*детал|подмен)",
    },
    {
        "id": "fake_counterfeit",
        "label": "Подозрение на подделку",
        "short": "Контрафакт",
        "fix_action": "Сертификаты / Честный ЗНАК в карточке + защита от подмены на складе",
        "fix_cost_hint": "Маркировка",
        "avoidable_share": 0.85,
        "return_multiplier": 0.85,
        "pattern": r"(?:подделк|пал[ьё]|не оригинал|контрафакт|дешев.*аналог|китайск.*подделк|фасильтификац|фальсификац)",
    },
]

CATEGORY_DEFAULTS = {
    "clothing": {"avg_price": 2900, "cogs_pct": 38, "wb_comm_pct": 25, "log_fwd": 115, "log_rev": 50, "base_buyout": 42, "monthly_orders": 1800},
    "electronics": {"avg_price": 3400, "cogs_pct": 48, "wb_comm_pct": 19, "log_fwd": 130, "log_rev": 50, "base_buyout": 84, "monthly_orders": 1200},
    "cosmetics": {"avg_price": 1150, "cogs_pct": 32, "wb_comm_pct": 23, "log_fwd": 85, "log_rev": 50, "base_buyout": 88, "monthly_orders": 2400},
    "food": {"avg_price": 850, "cogs_pct": 42, "wb_comm_pct": 18, "log_fwd": 90, "log_rev": 50, "base_buyout": 90, "monthly_orders": 2200},
    "kids": {"avg_price": 1950, "cogs_pct": 40, "wb_comm_pct": 22, "log_fwd": 110, "log_rev": 50, "base_buyout": 74, "monthly_orders": 1400},
    "home": {"avg_price": 1700, "cogs_pct": 39, "wb_comm_pct": 22, "log_fwd": 125, "log_rev": 50, "base_buyout": 82, "monthly_orders": 1500},
    "sport": {"avg_price": 2600, "cogs_pct": 41, "wb_comm_pct": 21, "log_fwd": 120, "log_rev": 50, "base_buyout": 76, "monthly_orders": 1100},
}

RU_STOP = [
    "это", "как", "так", "все", "всё", "что", "для", "при", "или", "под", "над", "без", "про", "еще", "ещё",
    "уже", "очень", "просто", "вообще", "только", "если", "есть", "было", "была", "были", "будет", "быть",
    "меня", "мне", "мой", "моя", "мои", "вас", "вам", "они", "она", "оно", "его", "ее", "её", "них", "нам",
    "раз", "два", "три", "после", "через", "даже", "тоже", "него", "нее", "нет", "также", "чтобы", "когда",
    "потому", "поэтому", "товар", "товара", "деньги", "денег", "минус", "минусы", "минусов", "плюс", "плюсы",
    "купила", "купил", "заказала", "заказал", "пришел", "пришёл", "пришла", "пришло", "пришли", "взяла", "взял",
    "можно", "нужно", "надо", "один", "одна", "одно", "одни", "этого", "этой", "этот", "эти", "эту", "здесь",
    "там", "тут", "них", "том", "тем", "чем", "вот", "прям", "либо", "пока", "сразу", "совсем", "почти", "больше"
]


def wilson_bounds(k: np.ndarray, n: np.ndarray, z: float = 1.96):
    p = np.where(n > 0, k / n, 0.0)
    n_safe = np.maximum(n, 1)
    denom = 1.0 + (z**2) / n_safe
    center = (p + (z**2) / (2.0 * n_safe)) / denom
    half = (z * np.sqrt((p * (1.0 - p) + (z**2) / (4.0 * n_safe)) / n_safe)) / denom
    return np.clip(center - half, 0, 1), np.clip(center + half, 0, 1)


def clean_snippet(text: str, max_len: int = 190) -> str:
    if not isinstance(text, str):
        return ""
    s = re.sub(r"\s+", " ", text).strip()
    if len(s) <= max_len:
        return s
    return s[: max_len - 1].rsplit(" ", 1)[0] + "…"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    df = pd.read_csv(args.input, encoding="utf-8-sig")
    df["date"] = pd.to_datetime(df["date"], errors="coerce")
    df["is_neg"] = (df["rating"] <= 3).astype(int)
    df["is_crit"] = (df["rating"] <= 2).astype(int)
    df["full_text"] = (
        df["cons"].fillna("") + " " + df["text"].fillna("") + " " + df["pros"].fillna("")
    ).str.lower()
    df["neg_text"] = (df["cons"].fillna("") + " " + df["text"].fillna("")).str.lower()

    for spec in DEFECT_SPECS:
        df["d_" + spec["id"]] = df["neg_text"].str.contains(spec["pattern"], regex=True, na=False).astype(int)

    d_cols = ["d_" + s["id"] for s in DEFECT_SPECS]
    neg_df = df[df["is_neg"] == 1].copy()
    pos_df = df[df["rating"] >= 4].copy()

    hidden_size_pat = r"(?:маломер|большемер|на размер больше|на размер меньше|перезаказ)"
    hidden_pkg_pat = r"(?:помят|рван.*коробк|мятая коробк|упаковк.*порван|протек)"
    pos_df["hidden_size"] = pos_df["full_text"].str.contains(hidden_size_pat, regex=True, na=False).astype(int)
    pos_df["hidden_pkg"] = pos_df["full_text"].str.contains(hidden_pkg_pat, regex=True, na=False).astype(int)

    rating_dist = [
        {"rating": r, "count": int((df["rating"] == r).sum()), "share": round(float((df["rating"] == r).mean() * 100), 1)}
        for r in [1, 2, 3, 4, 5]
    ]
    clothing_hidden_size = float(pos_df[pos_df["category"] == "clothing"]["hidden_size"].mean() * 100)
    overview = {
        "total_reviews": int(len(df)),
        "unique_products": int(df["product_id"].nunique()),
        "categories_count": int(df["category"].nunique()),
        "date_min": str(df["date"].min().date()),
        "date_max": str(df["date"].max().date()),
        "avg_rating": round(float(df["rating"].mean()), 2),
        "neg_count": int(len(neg_df)),
        "neg_rate_pct": round(float(df["is_neg"].mean() * 100), 1),
        "crit_rate_pct": round(float(df["is_crit"].mean() * 100), 1),
        "taxonomy_coverage_pct": round(float((neg_df[d_cols].sum(axis=1) > 0).mean() * 100), 1),
        "clothing_hidden_size_pct": round(clothing_hidden_size, 1),
        "rating_distribution": rating_dist,
    }

    defects_meta = []
    for spec in DEFECT_SPECS:
        col = "d_" + spec["id"]
        sub_all = df[df[col] == 1]
        sub_neg = neg_df[neg_df[col] == 1]
        sub_pos = pos_df[pos_df["full_text"].str.contains(spec["pattern"], regex=True, na=False)]
        defects_meta.append({
            "id": spec["id"],
            "label": spec["label"],
            "short": spec["short"],
            "fix_action": spec["fix_action"],
            "fix_cost_hint": spec["fix_cost_hint"],
            "avoidable_share": spec["avoidable_share"],
            "return_multiplier": spec["return_multiplier"],
            "neg_count": int(len(sub_neg)),
            "share_of_neg_pct": round(float(len(sub_neg) / len(neg_df) * 100), 1),
            "pos_mentions": int(len(sub_pos)),
            "avg_rating": round(float(sub_all["rating"].mean()), 2),
            "crit_1_2_rate_pct": round(float(sub_all["is_crit"].mean() * 100), 1),
        })

    categories = []
    for cat_id, g in df.groupby("category"):
        label = g["category_label"].iloc[0]
        g_neg = neg_df[neg_df["category"] == cat_id]
        g_pos = pos_df[pos_df["category"] == cat_id]
        profile = {}
        sample_quotes = {}
        for spec in DEFECT_SPECS:
            col = "d_" + spec["id"]
            profile[spec["id"]] = round(float(g_neg[col].mean() * 100), 1)
            q_sub = g_neg[g_neg[col] == 1].copy()
            def pick_matching_text(row):
                c = row["cons"] if isinstance(row["cons"], str) else ""
                t = row["text"] if isinstance(row["text"], str) else ""
                if len(c.strip()) > 20 and re.search(spec["pattern"], c.lower()):
                    return c
                if len(t.strip()) > 20 and re.search(spec["pattern"], t.lower()):
                    return t
                return c if len(c.strip()) > 20 else t
            q_sub["disp"] = q_sub.apply(pick_matching_text, axis=1)
            q_sub["matches_disp"] = q_sub["disp"].str.lower().str.contains(spec["pattern"], regex=True, na=False).astype(int)
            q_sub["score"] = q_sub["matches_disp"] * 1000 + (3 - q_sub["rating"]) * 100 + np.minimum(q_sub["disp"].str.len(), 220)
            q_sub = q_sub.sort_values("score", ascending=False).head(2)
            quotes = []
            for _, row in q_sub.iterrows():
                raw_q = row["disp"]
                quotes.append({
                    "review_id": int(row["review_id"]),
                    "product_id": int(row["product_id"]),
                    "rating": int(row["rating"]),
                    "date": str(row["date"].date()) if pd.notna(row["date"]) else "",
                    "snippet": clean_snippet(str(raw_q), 185),
                })
            sample_quotes[spec["id"]] = quotes

        hidden_quotes = []
        hq_sub = g_pos[g_pos["hidden_size"] == 1].head(3)
        for _, row in hq_sub.iterrows():
            raw_q = row["text"] if isinstance(row["text"], str) and len(row["text"].strip()) > 20 else row["cons"]
            hidden_quotes.append({
                "product_id": int(row["product_id"]),
                "rating": int(row["rating"]),
                "snippet": clean_snippet(str(raw_q), 160),
            })

        categories.append({
            "id": cat_id,
            "label": label,
            "reviews": int(len(g)),
            "products": int(g["product_id"].nunique()),
            "avg_rating": round(float(g["rating"].mean()), 2),
            "neg_rate_pct": round(float(g["is_neg"].mean() * 100), 1),
            "crit_rate_pct": round(float(g["is_crit"].mean() * 100), 1),
            "hidden_size_pos_pct": round(float(g_pos["hidden_size"].mean() * 100), 1),
            "hidden_pkg_pos_pct": round(float(g_pos["hidden_pkg"].mean() * 100), 1),
            "defect_profile": profile,
            "sample_quotes": sample_quotes,
            "hidden_quotes": hidden_quotes,
            "defaults": CATEGORY_DEFAULTS[cat_id],
        })
    categories.sort(key=lambda x: -x["neg_rate_pct"])

    prior_p = float(df["is_neg"].mean())
    m = 10.0
    agg_dict = {
        "n": ("rating", "size"),
        "neg": ("is_neg", "sum"),
        "crit": ("is_crit", "sum"),
        "avg_rating": ("rating", "mean"),
    }
    for spec in DEFECT_SPECS:
        agg_dict[spec["id"]] = ("d_" + spec["id"], "sum")

    prod = df.groupby(["product_id", "category", "category_label"]).agg(**agg_dict).reset_index()
    prod["raw_neg_rate"] = prod["neg"] / prod["n"]
    prod["eb_neg_rate"] = (prod["neg"] + m * prior_p) / (prod["n"] + m)
    lb, ub = wilson_bounds(prod["neg"].to_numpy(), prod["n"].to_numpy(), 1.96)
    prod["wilson_lb"] = lb
    prod["wilson_ub"] = ub

    def build_sku_entry(row):
        def_counts = {s["id"]: int(row[s["id"]]) for s in DEFECT_SPECS}
        top_def_id = max(def_counts, key=def_counts.get)
        top_def_label = next(s["short"] for s in DEFECT_SPECS if s["id"] == top_def_id) if def_counts[top_def_id] > 0 else "Общий негатив"
        sub = df[df["product_id"] == row["product_id"]].sort_values(["rating", "date"]).head(3)
        ex = []
        for _, r in sub.iterrows():
            txt = r["cons"] if isinstance(r["cons"], str) and len(r["cons"].strip()) > 15 else r["text"]
            ex.append({
                "rating": int(r["rating"]),
                "date": str(r["date"].date()) if pd.notna(r["date"]) else "",
                "snippet": clean_snippet(str(txt), 150),
            })
        return {
            "product_id": int(row["product_id"]),
            "category": row["category"],
            "category_label": row["category_label"],
            "n": int(row["n"]),
            "neg": int(row["neg"]),
            "crit": int(row["crit"]),
            "avg_rating": round(float(row["avg_rating"]), 2),
            "raw_neg_pct": round(float(row["raw_neg_rate"] * 100), 1),
            "eb_neg_pct": round(float(row["eb_neg_rate"] * 100), 1),
            "wilson_lb_pct": round(float(row["wilson_lb"] * 100), 1),
            "wilson_ub_pct": round(float(row["wilson_ub"] * 100), 1),
            "top_defect": top_def_label,
            "examples": ex,
        }

    naive_skus = [
        build_sku_entry(r)
        for _, r in prod[(prod["raw_neg_rate"] == 1.0) & (prod["n"] <= 2)].sort_values(["n", "product_id"]).head(8).iterrows()
    ]
    reliable_skus = [
        build_sku_entry(r)
        for _, r in prod[prod["n"] >= 8].sort_values("wilson_lb", ascending=False).head(15).iterrows()
    ]

    vec = TfidfVectorizer(
        max_features=2500,
        min_df=10,
        max_df=0.4,
        ngram_range=(1, 2),
        stop_words=RU_STOP,
        token_pattern=r"(?u)\b[а-яё]{3,}\b",
    )
    X = vec.fit_transform(neg_df["neg_text"])
    nmf = NMF(n_components=8, random_state=42, max_iter=300)
    W = nmf.fit_transform(X)
    terms = np.array(vec.get_feature_names_out())
    topic_assign = W.argmax(axis=1)
    def infer_topic_title(top_terms):
        joined = " ".join(top_terms)
        if "пункте" in joined or "выдачи" in joined:
            return "ПВЗ и упаковка: «мятая коробка / не проверил в пункте»"
        if "продавец" in joined or "возврат" in joined or "заявку" in joined:
            return "Отказ продавца по заявке на возврат"
        if "заряд" in joined or "часы" in joined or "телефон" in joined or "работает" in joined:
            return "Электроника: батарея, заряд и отказы"
        if "запах" in joined or "крем" in joined or "волосы" in joined or "шампунь" in joined:
            return "Косметика: запах, раздражение, нет эффекта"
        if "кофе" in joined or "вкус" in joined or "чай" in joined or "мед" in joined:
            return "Продукты: вкус, свежесть, качество сырья"
        if "размер" in joined or "фото" in joined or "цвет" in joined or "ткань" in joined:
            return "Несоответствие фото, цвету и размеру"
        if "коробк" in joined or "упаковк" in joined or "подарок" in joined:
            return "Мятая коробка и испорченная упаковка"
        return "Общее разочарование в качестве и цене"

    nmf_topics = []
    for idx, comp in enumerate(nmf.components_):
        top_terms = [str(t) for t in terms[comp.argsort()[-8:][::-1]]]
        cnt = int((topic_assign == idx).sum())
        nmf_topics.append({
            "id": idx + 1,
            "title": infer_topic_title(top_terms),
            "docs_count": cnt,
            "share_pct": round(cnt / len(neg_df) * 100, 1),
            "terms": top_terms,
        })
    nmf_topics.sort(key=lambda x: -x["docs_count"])

    payload = {
        "meta": {
            "dataset": "Hplss/wb-review-dataset (Wildberries, RU)",
            "prior_neg_rate_pct": round(prior_p * 100, 2),
            "eb_prior_strength": m,
        },
        "overview": overview,
        "defects": defects_meta,
        "categories": categories,
        "sku_scoring": {
            "naive_noise_count": int(((prod["raw_neg_rate"] == 1.0) & (prod["n"] <= 2)).sum()),
            "total_skus": int(len(prod)),
            "skus_n_ge_8": int((prod["n"] >= 8).sum()),
            "naive_sample": naive_skus,
            "reliable_top": reliable_skus,
        },
        "nmf_topics": nmf_topics,
    }

    out_file = out_dir / "wb_insights.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(f"Wrote {out_file} ({out_file.stat().st_size / 1024:.1f} KB)")
    print(f"Naive 100%-neg noise SKUs (n<=2): {payload['sku_scoring']['naive_noise_count']} out of {payload['sku_scoring']['total_skus']}")


if __name__ == "__main__":
    main()
