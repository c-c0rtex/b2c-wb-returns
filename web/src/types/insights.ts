export interface RatingBucket {
  rating: number;
  count: number;
  share: number;
}

export interface DefectMeta {
  id: string;
  label: string;
  short: string;
  fix_action: string;
  fix_cost_hint: string;
  avoidable_share: number;
  return_multiplier: number;
  neg_count: number;
  share_of_neg_pct: number;
  pos_mentions: number;
  avg_rating: number;
  crit_1_2_rate_pct: number;
}

export interface SampleQuote {
  review_id?: number;
  product_id: number;
  rating: number;
  date?: string;
  snippet: string;
}

export interface CategoryDefaults {
  avg_price: number;
  cogs_pct: number;
  wb_comm_pct: number;
  log_fwd: number;
  log_rev: number;
  base_buyout: number;
  monthly_orders: number;
}

export interface CategoryData {
  id: string;
  label: string;
  reviews: number;
  products: number;
  avg_rating: number;
  neg_rate_pct: number;
  crit_rate_pct: number;
  hidden_size_pos_pct: number;
  hidden_pkg_pos_pct: number;
  defect_profile: Record<string, number>;
  sample_quotes: Record<string, SampleQuote[]>;
  hidden_quotes: SampleQuote[];
  defaults: CategoryDefaults;
}

export interface SkuEntry {
  product_id: number;
  category: string;
  category_label: string;
  n: number;
  neg: number;
  crit: number;
  avg_rating: number;
  raw_neg_pct: number;
  eb_neg_pct: number;
  wilson_lb_pct: number;
  wilson_ub_pct: number;
  top_defect: string;
  examples: SampleQuote[];
}

export interface NmfTopic {
  id: number;
  title: string;
  docs_count: number;
  share_pct: number;
  terms: string[];
}

export interface WbInsightsData {
  meta: {
    dataset: string;
    prior_neg_rate_pct: number;
    eb_prior_strength: number;
  };
  overview: {
    total_reviews: number;
    unique_products: number;
    categories_count: number;
    date_min: string;
    date_max: string;
    avg_rating: number;
    neg_count: number;
    neg_rate_pct: number;
    crit_rate_pct: number;
    taxonomy_coverage_pct: number;
    clothing_hidden_size_pct: number;
    rating_distribution: RatingBucket[];
  };
  defects: DefectMeta[];
  categories: CategoryData[];
  sku_scoring: {
    naive_noise_count: number;
    total_skus: number;
    skus_n_ge_8: number;
    naive_sample: SkuEntry[];
    reliable_top: SkuEntry[];
  };
  nmf_topics: NmfTopic[];
}
