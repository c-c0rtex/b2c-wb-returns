import re
import json
import numpy as np
import pandas as pd
from scipy import stats
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import NMF

DATA_PATH = "/home/mikita/portfolio/b2c-wb-returns/data/wb_reviews.csv"
df = pd.read_csv(DATA_PATH, encoding="utf-8-sig")
df["date"] = pd.to_datetime(df["date"], errors="coerce")
df["year"] = df["date"].dt.year
df["ym"] = df["date"].dt.to_period("M").astype(str)
df["is_neg"] = (df["rating"] <= 3).astype(int)
df["is_crit"] = (df["rating"] <= 2).astype(int)
df["full_neg_text"] = (
    df["cons"].fillna("") + " " + df["text"].fillna("")
).str.lower()

print("=== 1. OVERVIEW ===")
print(f"Total reviews: {len(df):,} | Products: {df.product_id.nunique():,}")
print(f"Date range: {df.date.min().date()} .. {df.date.max().date()}")
print("By year (top 8):")
print(df.groupby("year").agg(n=("rating", "size"), neg_rate=("is_neg", "mean"), avg_rating=("rating", "mean")).tail(8))

print("\n=== 2. CATEGORY STATS ===")
cat_stats = df.groupby(["category", "category_label"]).agg(
    reviews=("rating", "size"),
    products=("product_id", "nunique"),
    avg_rating=("rating", "mean"),
    neg_1_3_pct=("is_neg", lambda s: s.mean() * 100),
    crit_1_2_pct=("is_crit", lambda s: s.mean() * 100),
    has_cons_pct=("cons", lambda s: (s.fillna("").str.strip().str.len() > 5).mean() * 100),
).sort_values("neg_1_3_pct", ascending=False)
print(cat_stats.round(2).to_string())

print("\n=== 3. DEFECT TAXONOMY (MULTI-LABEL REGEX + SEVERITY) ===")
DEFECT_PATTERNS = {
    "packaging_damage": r"(упаковк|коробк|помят|разбит|протек|пролил|вскрыт|порван.*пакет|грязн|заляпан|футбол|пупырк|сломан.*крышк)",
    "defect_quality": r"(брак|сломал|не работает|перестал|отвалил|порвал|разошл.*шв|тресн|крив|поцарап|дефект|дырк|торчат нитк|отклеил|не включа|глюч|шумит|не заряж)",
    "size_fit_mismatch": r"(маломер|большемер|не подош.*размер|размер.*не соотв|тесн|жм[её]т|узки|велик[иоа]|мал[ыоа]\b|коротк|длинн|сетк.*размер)",
    "wrong_item_missing": r"(прислали не то|другой цвет|другой товар|не тот|перепутал|не хватает|недокомплект|нет в комплекте|не положил|отсутств.*детал|подмен)",
    "fake_counterfeit": r"(подделк|пал[ьё]|не оригинал|контрафакт|дешев.*аналог|китайск.*подделк)",
    "mismatch_listing": r"(не соответствует|на фото|описани|ожидал.*друг|совсем не|цвет.*отлича|выглядит.*дешев|обман|вводят в заблужд)",
    "return_pvz_friction": r"(возврат|отказ|пвз|не приняли|платный возврат|списали за возврат|вернуть деньги|заявк.*отклон)",
    "expiry_smell_allergy": r"(просроч|срок годност|воня|запах|аллерг|раздражен|испорч|плесен|прогорк|сухой|высох|просрочен)",
    "delivery_delay": r"(долг.*достав|задерж.*достав|ехал.*недел|опоздал|шло долго)",
}

neg_df = df[df["is_neg"] == 1].copy()
for name, pat in DEFECT_PATTERNS.items():
    df[f"d_{name}"] = df["full_neg_text"].str.contains(pat, regex=True, na=False).astype(int)
    neg_df[f"d_{name}"] = df.loc[neg_df.index, f"d_{name}"]

# Check coverage on 1-3 star reviews
d_cols = [f"d_{k}" for k in DEFECT_PATTERNS]
neg_df["any_defect"] = (neg_df[d_cols].sum(axis=1) > 0).astype(int)
print(f"Negative (1-3★) count: {len(neg_df):,} | Covered by taxonomy: {neg_df.any_defect.mean()*100:.1f}%")

summary_rows = []
for name in DEFECT_PATTERNS:
    col = f"d_{name}"
    sub = df[df[col] == 1]
    sub_neg = neg_df[neg_df[col] == 1]
    summary_rows.append({
        "defect": name,
        "neg_cnt": len(sub_neg),
        "share_of_neg_%": len(sub_neg) / len(neg_df) * 100,
        "avg_rating_when_present": sub["rating"].mean(),
        "crit_1_2_rate_%": sub["is_crit"].mean() * 100,
    })
print(pd.DataFrame(summary_rows).sort_values("neg_cnt", ascending=False).round(2).to_string(index=False))

print("\n=== 4. DEFECT PROFILE BY CATEGORY (% of 1-3★ reviews) ===")
cat_def = neg_df.groupby("category")[d_cols].mean() * 100
cat_def.columns = [c.replace("d_", "") for c in cat_def.columns]
print(cat_def.round(1).to_string())

print("\n=== 5. BAYESIAN / EMPIRICAL BAYES PRODUCT RISK (MIN 8 REVIEWS) ===")
prior_p = df["is_neg"].mean()
# Empirical Bayes shrinkage (Beta prior with strength m=10)
m = 10.0
prod = df.groupby(["product_id", "category_label"]).agg(
    n=("rating", "size"),
    neg=("is_neg", "sum"),
    crit=("is_crit", "sum"),
    avg_rating=("rating", "mean"),
    avg_defects=("d_defect_quality", "mean"),
    pkg_rate=("d_packaging_damage", "mean"),
    return_mentions=("d_return_pvz_friction", "sum"),
).reset_index()
prod["raw_neg_rate"] = prod["neg"] / prod["n"]
prod["eb_neg_rate"] = (prod["neg"] + m * prior_p) / (prod["n"] + m)
# Wilson lower bound (95% CI) for negative rate
z = 1.96
p_hat = prod["raw_neg_rate"]
n_val = prod["n"]
denom = 1 + z**2 / n_val
center = (p_hat + z**2 / (2 * n_val)) / denom
half = (z * np.sqrt((p_hat * (1 - p_hat) + z**2 / (4 * n_val)) / n_val)) / denom
prod["wilson_lb"] = np.clip(center - half, 0, 1)

print("Top 12 highest-risk products (by Wilson LB of neg_rate, n>=8):")
print(prod[prod["n"] >= 8].sort_values("wilson_lb", ascending=False).head(12)[
    ["product_id", "category_label", "n", "neg", "crit", "avg_rating", "eb_neg_rate", "wilson_lb", "return_mentions"]
].round(3).to_string(index=False))

print("\n=== 6. NMF UNSUPERVISED TOPICS ON 1-3★ CONS/TEXT ===")
RU_STOP = [
    "это", "как", "так", "все", "всё", "что", "для", "при", "или", "под", "над", "без", "про", "еще", "ещё",
    "уже", "очень", "просто", "вообще", "только", "если", "есть", "было", "была", "были", "будет", "быть",
    "меня", "мне", "мой", "моя", "мои", "вас", "вам", "они", "она", "оно", "его", "ее", "её", "них", "нам",
    "раз", "два", "три", "после", "через", "даже", "тоже", "него", "нее", "нет", "также", "чтобы", "когда",
    "потому", "поэтому", "товар", "товара", "деньги", "денег", "минус", "минусы", "минусов", "плюс", "плюсы",
    "купила", "купил", "заказала", "заказал", "пришел", "пришёл", "пришла", "пришло", "пришли", "взяла", "взял",
    "можно", "нужно", "надо", "один", "одна", "одно", "одни", "этого", "этой", "этот", "эти", "эту", "здесь",
    "там", "тут", "них", "том", "тем", "чем", "вот", "прям", "либо", "пока", "сразу", "совсем", "почти"
]
vec = TfidfVectorizer(max_features=3000, min_df=10, max_df=0.4, ngram_range=(1, 2), stop_words=RU_STOP, token_pattern=r"(?u)\b[а-яё]{3,}\b")
X = vec.fit_transform(neg_df["full_neg_text"])
nmf = NMF(n_components=8, random_state=42, max_iter=300)
W = nmf.fit_transform(X)
terms = np.array(vec.get_feature_names_out())
for i, comp in enumerate(nmf.components_):
    top_terms = ", ".join(terms[comp.argsort()[-10:][::-1]])
    print(f"Topic {i+1}: {top_terms}")
