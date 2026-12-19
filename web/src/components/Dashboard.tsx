"use client";

import React, { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
} from "recharts";
import {
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { WbInsightsData, SkuEntry } from "@/types/insights";
import MathBlock from "@/components/MathBlock";

interface Props {
  data: WbInsightsData;
}

const fmtRub = (v: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(v)) + " ₽";

const fmtInt = (v: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(v));

function heatStyle(pct: number): string {
  if (pct >= 24) return "bg-rose-100 text-rose-900 font-semibold";
  if (pct >= 17) return "bg-amber-100/90 text-amber-950 font-semibold";
  if (pct >= 10) return "bg-stone-200/80 text-stone-900 font-medium";
  if (pct >= 5) return "bg-stone-100/90 text-stone-600";
  return "bg-stone-50 text-stone-400";
}

export default function Dashboard({ data }: Props) {
  const [selectedCatId, setSelectedCatId] = useState<string>("clothing");
  const [selectedDefectId, setSelectedDefectId] = useState<string>("size_fit_mismatch");
  const [skuMode, setSkuMode] = useState<"reliable" | "naive">("reliable");
  const [selectedSku, setSelectedSku] = useState<SkuEntry>(data.sku_scoring.reliable_top[0]);
  const [showAllMobileSkus, setShowAllMobileSkus] = useState<boolean>(false);

  const activeCat = useMemo(
    () => data.categories.find((c) => c.id === selectedCatId) ?? data.categories[0],
    [data.categories, selectedCatId]
  );

  const [simParams, setSimParams] = useState(() => activeCat.defaults);

  const handleSelectCategory = (catId: string) => {
    setSelectedCatId(catId);
    const nextCat = data.categories.find((c) => c.id === catId);
    if (nextCat) {
      setSimParams(nextCat.defaults);
      const entries = Object.entries(nextCat.defect_profile);
      entries.sort((a, b) => b[1] - a[1]);
      if (entries[0]) setSelectedDefectId(entries[0][0]);
    }
  };

  const economics = useMemo(() => {
    const P = simParams.avg_price;
    const cogs = P * (simParams.cogs_pct / 100);
    const comm = P * (simParams.wb_comm_pct / 100);
    const b = Math.max(0.15, Math.min(0.98, simParams.base_buyout / 100));
    const L_fwd = simParams.log_fwd;
    const L_rev = simParams.log_rev;
    const orders = simParams.monthly_orders;

    const effLogisticsPerSale = (L_fwd + (1 - b) * L_rev) / b;
    const unitMargin = P - cogs - comm - effLogisticsPerSale;
    const soldUnits = orders * b;
    const nonBuyoutOrders = orders * (1 - b);
    const monthlyLogisticsBurnOnReturns = nonBuyoutOrders * (L_fwd + L_rev);
    const monthlyProfit = soldUnits * unitMargin;

    const defectWeights = data.defects.map((d) => {
      const sharePct = activeCat.defect_profile[d.id] ?? 0;
      const hiddenBoost = d.id === "size_fit_mismatch" ? activeCat.hidden_size_pos_pct * 0.8 : 0;
      const weight = (sharePct + hiddenBoost) * d.return_multiplier;
      return { defect: d, sharePct, hiddenBoost, weight };
    });
    const totalWeight = defectWeights.reduce((acc, x) => acc + x.weight, 0) || 1;

    const defectWriteOffPool =
      orders * (activeCat.crit_rate_pct / 100) * 0.14 * (cogs * 0.65 + L_fwd + L_rev);
    const addressableReturnBurn = monthlyLogisticsBurnOnReturns * 0.55;
    const totalDefectLossMonthly = addressableReturnBurn + defectWriteOffPool;

    const breakdown = defectWeights
      .map(({ defect, sharePct, hiddenBoost, weight }) => {
        const monthlyLoss = totalDefectLossMonthly * (weight / totalWeight);
        const potentialSavings = monthlyLoss * defect.avoidable_share;
        return {
          id: defect.id,
          short: defect.short,
          label: defect.label,
          sharePct,
          hiddenBoost: Number(hiddenBoost.toFixed(1)),
          monthlyLoss: Math.round(monthlyLoss),
          potentialSavings: Math.round(potentialSavings),
          fixAction: defect.fix_action,
          fixCostHint: defect.fix_cost_hint,
        };
      })
      .sort((a, b2) => b2.monthlyLoss - a.monthlyLoss);

    const top3Savings = breakdown.slice(0, 3).reduce((acc, x) => acc + x.potentialSavings, 0);

    return {
      effLogisticsPerSale,
      unitMargin,
      soldUnits,
      nonBuyoutOrders,
      monthlyLogisticsBurnOnReturns,
      monthlyProfit,
      totalDefectLossMonthly,
      top3Savings,
      breakdown,
    };
  }, [simParams, activeCat, data.defects]);

  const activeDefectMeta = useMemo(
    () => data.defects.find((d) => d.id === selectedDefectId) ?? data.defects[0],
    [data.defects, selectedDefectId]
  );

  const activeQuotes = activeCat.sample_quotes[selectedDefectId] ?? [];
  const skuList =
    skuMode === "reliable" ? data.sku_scoring.reliable_top : data.sku_scoring.naive_sample;
  const mobileSkuList = showAllMobileSkus ? skuList : skuList.slice(0, 6);

  const handleSkuModeChange = (mode: "reliable" | "naive") => {
    setSkuMode(mode);
    setShowAllMobileSkus(false);
    const list = mode === "reliable" ? data.sku_scoring.reliable_top : data.sku_scoring.naive_sample;
    if (list[0]) setSelectedSku(list[0]);
  };

  return (
    <div className="min-h-screen bg-[#fafaf8] text-[#161614]">
      {/* Minimal Sticky Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#e5e3dc] bg-[#fafaf8]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-3.5 py-2.5 sm:px-8 sm:py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#161614] font-num text-xs font-semibold text-white">
              WB
            </span>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[13px] font-semibold tracking-tight text-[#161614] sm:text-sm">
                B2C Case Study · Экономика возвратов
              </div>
              <div className="truncate text-[10px] text-[#7f7d75] sm:text-[11px]">
                Next.js · Python · scikit-learn · Docker · Caddy
              </div>
            </div>
          </div>
          <nav className="hidden items-center gap-6 text-xs font-medium text-[#55544f] md:flex">
            <a href="#matrix" className="hover:text-[#161614] transition">
              Матрица дефектов
            </a>
            <a href="#simulator" className="hover:text-[#161614] transition">
              Потери в ₽
            </a>
            <a href="#skus" className="hover:text-[#161614] transition">
              Скоринг SKU
            </a>
            <a href="#methodology" className="hover:text-[#161614] transition">
              Методология
            </a>
          </nav>
        </div>
        {/* Mobile quick-jump pills */}
        <div className="flex gap-1.5 overflow-x-auto border-t border-[#efede7] px-3.5 py-1.5 text-[11px] font-medium text-[#55544f] no-scrollbar md:hidden">
          <a href="#matrix" className="shrink-0 rounded-full bg-[#f4f3ef] px-2.5 py-1">
            Матрица
          </a>
          <a href="#simulator" className="shrink-0 rounded-full bg-[#f4f3ef] px-2.5 py-1">
            Потери в ₽
          </a>
          <a href="#skus" className="shrink-0 rounded-full bg-[#f4f3ef] px-2.5 py-1">
            Скоринг SKU
          </a>
          <a href="#methodology" className="shrink-0 rounded-full bg-[#f4f3ef] px-2.5 py-1">
            Формулы
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-9 px-3.5 py-6 sm:space-y-14 sm:px-8 sm:py-12">
        {/* Editorial Hero */}
        <section className="space-y-5 sm:space-y-8">
          <div className="max-w-3xl space-y-3 sm:space-y-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium uppercase tracking-[0.07em] text-[#7f7d75] sm:text-xs">
              <span>Датасет Wildberries</span>
              <span>·</span>
              <span className="font-num normal-case tracking-normal text-[#55544f]">
                {fmtInt(data.overview.total_reviews)} отз. / {fmtInt(data.overview.unique_products)} SKU
              </span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden font-num normal-case tracking-normal text-[#55544f] sm:inline">
                {data.overview.date_min} .. {data.overview.date_max}
              </span>
            </div>

            <h1 className="text-[23px] font-bold leading-[1.18] tracking-[-0.025em] text-[#161614] sm:text-[42px] sm:leading-[1.12] sm:tracking-[-0.03em]">
              Почему высокий рейтинг карточки врёт, а типовые отчёты скрывают реальные потери маржи
            </h1>

            <p className="text-[13.5px] leading-relaxed text-[#55544f] sm:text-base">
              Универсальных формул для всех категорий не существует. Разбор{" "}
              <span className="font-medium text-[#161614]">{fmtInt(data.overview.total_reviews)}</span> реальных
              отзывов показывает: в одежде{" "}
              <span className="font-semibold text-[#b45309]">
                {data.overview.clothing_hidden_size_pct}% положительных отзывов (4–5★)
              </span>{" "}
              маскируют перезаказы из-за размера, в детских товарах недокомплект в 5× выше рынка, а
              наивная сортировка «худших карточек» на {data.sku_scoring.naive_noise_count} строк состоит
              из статистического шума.
            </p>
          </div>

          {/* Crisp 2x2 mobile / 4x1 desktop KPI Strip */}
          <div className="grid grid-cols-2 rounded-xl border border-[#e5e3dc] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] lg:grid-cols-4">
            <div className="border-b border-r border-[#e5e3dc] p-3.5 sm:p-5 lg:border-b-0">
              <div className="text-[11px] font-medium text-[#7f7d75] sm:text-xs">Скрытый налог (Одежда)</div>
              <div className="mt-1 font-num text-2xl font-semibold tracking-tight text-[#b45309] sm:mt-1.5 sm:text-3xl">
                {data.overview.clothing_hidden_size_pct}%
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#55544f] sm:mt-1.5 sm:text-xs">
                4–5★ отзывов содержат «маломерит / перезаказал» при рейтинге 4.24★
              </p>
            </div>
            <div className="border-b border-[#e5e3dc] p-3.5 sm:p-5 lg:border-b-0 lg:border-r">
              <div className="text-[11px] font-medium text-[#7f7d75] sm:text-xs">Главный триггер 1–2★</div>
              <div className="mt-1 font-num text-2xl font-semibold tracking-tight text-[#be123c] sm:mt-1.5 sm:text-3xl">
                54.6%
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#55544f] sm:mt-1.5 sm:text-xs">
                вероятность оценки 1–2★ при отказе или трении с возвратом на ПВЗ
              </p>
            </div>
            <div className="border-r border-[#e5e3dc] p-3.5 sm:p-5">
              <div className="text-[11px] font-medium text-[#7f7d75] sm:text-xs">Отсеянный шум</div>
              <div className="mt-1 font-num text-2xl font-semibold tracking-tight text-[#161614] sm:mt-1.5 sm:text-3xl">
                {data.sku_scoring.naive_noise_count}
                <span className="ml-1 text-xs font-normal text-[#7f7d75] sm:text-sm">SKU</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#55544f] sm:mt-1.5 sm:text-xs">
                «100% негатива» при n≤2 ломают наивный скоринг без Байеса
              </p>
            </div>
            <div className="p-3.5 sm:p-5">
              <div className="text-[11px] font-medium text-[#7f7d75] sm:text-xs">Охват таксономии</div>
              <div className="mt-1 font-num text-2xl font-semibold tracking-tight text-[#047857] sm:mt-1.5 sm:text-3xl">
                {data.overview.taxonomy_coverage_pct}%
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#55544f] sm:mt-1.5 sm:text-xs">
                из {fmtInt(data.overview.neg_count)} негативных 1–3★ отзывов + NMF
              </p>
            </div>
          </div>
        </section>

        {/* Section 1: Category x Defect Heatmap (Desktop table + Mobile native cards) */}
        <section id="matrix" className="space-y-4 border-t border-[#e5e3dc] pt-7 sm:space-y-5 sm:pt-10">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <div className="font-num text-[11px] font-medium text-[#7f7d75] sm:text-xs">
                СТРУКТУРА ДЕФЕКТОВ
              </div>
              <h2 className="mt-0.5 text-xl font-bold tracking-[-0.02em] text-[#161614] sm:mt-1 sm:text-2xl">
                Разные категории ломаются по-разному
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#55544f] sm:text-sm">
                Доля упоминаний дефекта среди 1–3★ отзывов (%). Выберите категорию и дефект, чтобы
                открыть реальные отзывы и обновить расчёт экономики.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3.5 whitespace-nowrap text-[11px] text-[#7f7d75] sm:gap-4 sm:text-xs">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-stone-200" /> 10–16%
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-amber-200" /> 17–23%
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-rose-200" /> ≥24%
              </span>
            </div>
          </div>

          {/* Mobile View: Category selector pills + 2-column defect grid (zero horizontal table scroll!) */}
          <div className="space-y-3 md:hidden">
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {data.categories.map((cat) => {
                const isActive = cat.id === activeCat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`shrink-0 rounded-lg border px-3 py-1.5 text-left transition ${
                      isActive
                        ? "border-[#161614] bg-[#161614] text-white"
                        : "border-[#e5e3dc] bg-white text-[#161614]"
                    }`}
                  >
                    <div className="text-xs font-semibold leading-tight">{cat.label}</div>
                    <div
                      className={`mt-0.5 font-num text-[10px] ${
                        isActive ? "text-stone-300" : "text-[#7f7d75]"
                      }`}
                    >
                      1–3★ {cat.neg_rate_pct}% · ★{cat.avg_rating}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-[#e5e3dc] bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <div className="mb-2.5 flex items-baseline justify-between border-b border-[#efede7] pb-2">
                <span className="text-xs font-semibold text-[#161614]">{activeCat.label}</span>
                <span className="font-num text-[11px] text-[#7f7d75]">
                  {fmtInt(activeCat.reviews)} отз. · 1–3★{" "}
                  <strong className="text-[#be123c]">{activeCat.neg_rate_pct}%</strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {data.defects.map((d) => {
                  const val = activeCat.defect_profile[d.id] ?? 0;
                  const cellSelected = selectedDefectId === d.id;
                  return (
                    <button
                      key={d.id}
                      onClick={() => setSelectedDefectId(d.id)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${heatStyle(
                        val
                      )} ${cellSelected ? "ring-2 ring-[#161614]" : ""}`}
                    >
                      <span className="truncate pr-1">{d.short}</span>
                      <span className="font-num shrink-0">{val.toFixed(1)}%</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Desktop View: Full 10-column Heatmap Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[#e5e3dc] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e5e3dc] bg-[#f7f6f2] text-[#55544f]">
                  <th className="px-4 py-3 font-semibold">Категория</th>
                  <th className="px-3 py-3 text-right font-semibold">1–3★</th>
                  {data.defects.map((d) => (
                    <th key={d.id} className="px-2.5 py-3 text-center font-semibold">
                      {d.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede7]">
                {data.categories.map((cat) => {
                  const isActive = cat.id === activeCat.id;
                  return (
                    <tr
                      key={cat.id}
                      onClick={() => handleSelectCategory(cat.id)}
                      className={`cursor-pointer transition ${
                        isActive ? "bg-[#f4f3ef]" : "hover:bg-[#fafaf8]"
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              isActive ? "bg-[#161614]" : "bg-[#d4d1c7]"
                            }`}
                          />
                          <span className="font-semibold text-[#161614]">{cat.label}</span>
                        </div>
                        <div className="pl-4 font-num text-[11px] text-[#7f7d75]">
                          {fmtInt(cat.reviews)} отз. · ★{cat.avg_rating}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-num font-semibold text-[#be123c]">
                        {cat.neg_rate_pct}%
                      </td>
                      {data.defects.map((d) => {
                        const val = cat.defect_profile[d.id] ?? 0;
                        const cellSelected = isActive && selectedDefectId === d.id;
                        return (
                          <td
                            key={d.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (cat.id !== activeCat.id) handleSelectCategory(cat.id);
                              setSelectedDefectId(d.id);
                            }}
                            className="p-1.5 text-center"
                          >
                            <div
                              className={`rounded-md px-2 py-1.5 font-num text-xs transition ${heatStyle(
                                val
                              )} ${cellSelected ? "ring-2 ring-[#161614] ring-offset-1" : ""}`}
                            >
                              {val.toFixed(1)}%
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Evidence Panel: Pull-quotes + Unsupervised NMF */}
          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
            <div className="rounded-xl border border-[#e5e3dc] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-6 lg:col-span-7">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#efede7] pb-2.5 sm:pb-3">
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#7f7d75] sm:text-[11px]">
                    Доказательства из сырых текстов
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-[#161614] sm:text-base">
                    {activeCat.label} → {activeDefectMeta.label}
                  </h3>
                </div>
                <span className="rounded-full bg-[#f4f3ef] px-2.5 py-0.5 font-num text-[11px] font-medium text-[#161614] sm:py-1 sm:text-xs">
                  {activeCat.defect_profile[activeDefectMeta.id]}% от негатива
                </span>
              </div>

              <div className="mt-3.5 space-y-3.5 sm:mt-4 sm:space-y-4">
                {activeQuotes.length > 0 ? (
                  activeQuotes.map((q, i) => (
                    <blockquote
                      key={i}
                      className="border-l-2 border-[#be123c] pl-3 text-[13px] leading-relaxed text-[#2b2a27] sm:pl-4 sm:text-sm"
                    >
                      <p>«{q.snippet}»</p>
                      <footer className="mt-1 font-num text-[11px] text-[#7f7d75]">
                        SKU #{q.product_id} · оценка ★{q.rating} · {q.date}
                      </footer>
                    </blockquote>
                  ))
                ) : (
                  <p className="text-xs text-[#7f7d75]">Нет выраженных примеров в этой ячейке.</p>
                )}
              </div>

              {activeCat.hidden_size_pos_pct >= 5 && activeCat.hidden_quotes.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-[#fffbeb] p-3.5 sm:mt-6 sm:p-4">
                  <div className="flex items-start gap-2 text-xs font-semibold text-[#92400e]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Аномалия «скрытого возврата» в положительных 4–5★ отзывах (
                      {activeCat.hidden_size_pos_pct}%)
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#78350f]">
                    Покупатель ставит 4–5★, поэтому в обычной аналитике карточка зелёная, но в
                    тексте пишет про маломерность и перезаказ другого размера (прямой убыток на
                    обратной логистике):
                  </p>
                  <div className="mt-2.5 space-y-2 sm:mt-3">
                    {activeCat.hidden_quotes.slice(0, 2).map((q, i) => (
                      <div
                        key={i}
                        className="border-l-2 border-amber-400 pl-2.5 text-xs text-[#451a03] sm:pl-3"
                      >
                        <span className="font-num font-semibold text-[#92400e]">
                          ★{q.rating} · SKU #{q.product_id}:
                        </span>{" "}
                        «{q.snippet}»
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Unsupervised NMF */}
            <div className="rounded-xl border border-[#e5e3dc] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-6 lg:col-span-5">
              <div className="border-b border-[#efede7] pb-2.5 sm:pb-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#7f7d75] sm:text-[11px]">
                  Валидация без ручной разметки
                </div>
                <h3 className="mt-0.5 text-sm font-semibold text-[#161614] sm:text-base">
                  Кластеры TF-IDF + NMF (6 845 отзывов)
                </h3>
              </div>
              <div className="mt-3.5 space-y-3 sm:mt-4 sm:space-y-3.5">
                {data.nmf_topics.slice(0, 6).map((t) => (
                  <div key={t.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-[#161614]">{t.title}</span>
                      <span className="font-num font-semibold text-[#55544f] shrink-0">
                        {t.share_pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#efede7]">
                      <div
                        className="h-full rounded-full bg-[#161614]"
                        style={{ width: `${Math.min(100, t.share_pct * 3.8)}%` }}
                      />
                    </div>
                    <div className="font-num text-[10px] text-[#7f7d75]">
                      {t.terms.slice(0, 5).join(" · ")}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Unit Economics & Fix ROI Simulator */}
        <section id="simulator" className="space-y-4 border-t border-[#e5e3dc] pt-7 sm:space-y-5 sm:pt-10">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <div className="font-num text-[11px] font-medium text-[#7f7d75] sm:text-xs">
                ЮНИТ-ЭКОНОМИКА
              </div>
              <h2 className="mt-0.5 text-xl font-bold tracking-[-0.02em] text-[#161614] sm:mt-1 sm:text-2xl">
                Перевод жалоб в потери маржи и приоритет фиксов
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#55544f] sm:text-sm">
                Модель для категории <strong className="text-[#161614]">{activeCat.label}</strong>:
                настройте тарифы и объём, чтобы увидеть потери в рублях по каждому кластеру.
              </p>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible sm:pb-0">
              {data.categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => handleSelectCategory(c.id)}
                  className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    c.id === activeCat.id
                      ? "border-[#161614] bg-[#161614] text-white"
                      : "border-[#e5e3dc] bg-white text-[#55544f] hover:border-[#b9b6ac] hover:text-[#161614]"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
            {/* Left Controls */}
            <div className="rounded-xl border border-[#e5e3dc] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-6 lg:col-span-4 space-y-4 sm:space-y-5">
              <div className="flex items-center gap-2 border-b border-[#efede7] pb-2.5 text-sm font-semibold text-[#161614] sm:pb-3">
                <SlidersHorizontal className="h-4 w-4 text-[#55544f]" />
                Параметры селлера WB
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:gap-4">
                {[
                  { key: "avg_price", label: "Средний чек", min: 400, max: 10000, step: 100, suffix: " ₽" },
                  { key: "monthly_orders", label: "Заказов в месяц", min: 200, max: 10000, step: 100, suffix: " шт" },
                  { key: "base_buyout", label: "Процент выкупа (b)", min: 25, max: 95, step: 1, suffix: "%" },
                  { key: "cogs_pct", label: "Себестоимость", min: 15, max: 65, step: 1, suffix: "%" },
                  { key: "wb_comm_pct", label: "Комиссия WB", min: 10, max: 35, step: 1, suffix: "%" },
                  { key: "log_fwd", label: "Логистика к клиенту", min: 50, max: 350, step: 5, suffix: " ₽" },
                  { key: "log_rev", label: "Обратная логистика", min: 33, max: 150, step: 5, suffix: " ₽" },
                ].map((ctrl) => {
                  const k = ctrl.key as keyof typeof simParams;
                  return (
                    <div key={ctrl.key}>
                      <div className="mb-1.5 flex justify-between text-xs">
                        <span className="text-[#55544f]">{ctrl.label}</span>
                        <span className="font-num font-semibold text-[#161614]">
                          {fmtInt(simParams[k])}
                          {ctrl.suffix}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={simParams[k]}
                        onChange={(e) =>
                          setSimParams((prev) => ({ ...prev, [k]: Number(e.target.value) }))
                        }
                        className="clean-range"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5 rounded-lg bg-[#f7f6f2] p-3 text-xs sm:space-y-2 sm:p-3.5">
                <div className="flex justify-between">
                  <span className="text-[#55544f]">Эфф. логистика / выкуп</span>
                  <span className="font-num font-semibold text-[#b45309]">
                    {fmtRub(economics.effLogisticsPerSale)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#55544f]">Маржа на 1 выкуп</span>
                  <span
                    className={`font-num font-semibold ${
                      economics.unitMargin > 0 ? "text-[#047857]" : "text-[#be123c]"
                    }`}
                  >
                    {fmtRub(economics.unitMargin)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[#e5e3dc] pt-1.5 sm:pt-2">
                  <span className="text-[#55544f]">Сгорает на невыкупах/мес</span>
                  <span className="font-num font-semibold text-[#be123c]">
                    {fmtRub(economics.monthlyLogisticsBurnOnReturns)}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Chart + Priority Fix List */}
            <div className="rounded-xl border border-[#e5e3dc] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-6 lg:col-span-8 space-y-5 sm:space-y-6">
              {/* Compact 3-metric bar (2+1 on tiny phones, 3-col on sm+) */}
              <div className="grid grid-cols-2 rounded-lg border border-[#efede7] bg-[#fafaf8] sm:grid-cols-3">
                <div className="border-b border-r border-[#efede7] p-3 sm:border-b-0 sm:p-4">
                  <div className="text-[10px] font-medium text-[#7f7d75] sm:text-[11px]">Потери / мес</div>
                  <div className="mt-0.5 font-num text-base font-bold text-[#be123c] sm:mt-1 sm:text-xl">
                    {fmtRub(economics.totalDefectLossMonthly)}
                  </div>
                </div>
                <div className="border-b border-[#efede7] p-3 sm:border-b-0 sm:border-r sm:p-4">
                  <div className="text-[10px] font-medium text-[#7f7d75] sm:text-[11px]">Топ-3 фикса / мес</div>
                  <div className="mt-0.5 font-num text-base font-bold text-[#047857] sm:mt-1 sm:text-xl">
                    +{fmtRub(economics.top3Savings)}
                  </div>
                </div>
                <div className="col-span-2 flex items-baseline justify-between p-3 sm:col-span-1 sm:block sm:p-4">
                  <div className="text-[10px] font-medium text-[#7f7d75] sm:text-[11px]">Эффект за год (Топ-3)</div>
                  <div className="font-num text-base font-bold text-[#161614] sm:mt-1 sm:text-xl">
                    +{fmtRub(economics.top3Savings * 12)}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7f7d75] sm:text-xs">
                  <span className="font-medium text-[#55544f]">Потери и возврат по кластерам (₽/мес)</span>
                  <div className="flex items-center gap-3 whitespace-nowrap sm:gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#be123c]" /> Топ-3 потерь
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#047857]" /> Экономия
                    </span>
                  </div>
                </div>
                <div className="h-56 w-full sm:h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={economics.breakdown}
                      layout="vertical"
                      margin={{ top: 4, right: 10, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#efede7" horizontal={false} />
                      <XAxis
                        type="number"
                        tick={{ fill: "#7f7d75", fontSize: 10 }}
                        axisLine={{ stroke: "#e5e3dc" }}
                        tickLine={false}
                        tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                      />
                      <YAxis
                        type="category"
                        dataKey="short"
                        width={76}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#161614", fontSize: 10.5, fontWeight: 500 }}
                      />
                      <Tooltip
                        cursor={{ fill: "#f4f3ef" }}
                        contentStyle={{
                          backgroundColor: "#ffffff",
                          border: "1px solid #e5e3dc",
                          borderRadius: "8px",
                          fontSize: "12px",
                          color: "#161614",
                          boxShadow: "0 4px 12px rgba(0,0,0,0.06)",
                        }}
                        formatter={(val: number, name: string) => [
                          fmtRub(val),
                          name === "monthlyLoss" ? "Потери / мес" : "Возврат при фиксе / мес",
                        ]}
                      />
                      <Bar dataKey="monthlyLoss" name="monthlyLoss" radius={[0, 3, 3, 0]} barSize={9} isAnimationActive={false}>
                        {economics.breakdown.map((entry, idx) => (
                          <Cell key={entry.id} fill={idx < 3 ? "#be123c" : "#cbd5e1"} />
                        ))}
                      </Bar>
                      <Bar
                        dataKey="potentialSavings"
                        name="potentialSavings"
                        fill="#047857"
                        radius={[0, 3, 3, 0]}
                        barSize={9}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="space-y-2 border-t border-[#efede7] pt-3.5 sm:space-y-2.5 sm:pt-4">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#7f7d75] sm:text-[11px]">
                  План действий с максимальным ROI ({activeCat.label})
                </div>
                <div className="divide-y divide-[#efede7]">
                  {economics.breakdown.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-2 sm:py-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[#161614] sm:gap-2 sm:text-sm">
                          <span>{item.label}</span>
                          <span className="rounded bg-[#f4f3ef] px-1.5 py-0.5 text-[10px] font-normal text-[#55544f] sm:text-[11px]">
                            {item.fixCostHint}
                          </span>
                        </div>
                        <p className="text-xs text-[#55544f]">{item.fixAction}</p>
                      </div>
                      <div className="flex items-baseline gap-2 shrink-0 sm:block sm:text-right">
                        <div className="font-num text-sm font-bold text-[#047857]">
                          +{fmtRub(item.potentialSavings)}/мес
                        </div>
                        <div className="font-num text-[11px] text-[#7f7d75]">
                          из {fmtRub(item.monthlyLoss)} потерь
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Statistical SKU Scoring */}
        <section id="skus" className="space-y-4 border-t border-[#e5e3dc] pt-7 sm:space-y-5 sm:pt-10">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <div className="font-num text-[11px] font-medium text-[#7f7d75] sm:text-xs">
                СТАТИСТИЧЕСКИЙ СКОРИНГ
              </div>
              <h2 className="mt-0.5 text-xl font-bold tracking-[-0.02em] text-[#161614] sm:mt-1 sm:text-2xl">
                Поиск токсичных SKU: наивный рейтинг vs Empirical Bayes
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#55544f] sm:text-sm">
                Среди {fmtInt(data.sku_scoring.total_skus)} товаров{" "}
                <strong className="text-[#161614]">{data.sku_scoring.naive_noise_count}</strong> имеют
                100% негатива при 1–2 отзывах. Сравните ширину 95%-го интервала Wilson в обоих
                режимах.
              </p>
            </div>

            <div className="grid w-full grid-cols-2 rounded-lg border border-[#e5e3dc] bg-[#f4f3ef] p-1 text-xs sm:inline-flex sm:w-auto">
              <button
                onClick={() => handleSkuModeChange("reliable")}
                className={`rounded-md px-2.5 py-1.5 text-center font-medium transition sm:px-3 ${
                  skuMode === "reliable"
                    ? "bg-white text-[#161614] shadow-xs"
                    : "text-[#55544f] hover:text-[#161614]"
                }`}
              >
                Bayes + Wilson LB
              </button>
              <button
                onClick={() => handleSkuModeChange("naive")}
                className={`rounded-md px-2.5 py-1.5 text-center font-medium transition sm:px-3 ${
                  skuMode === "naive"
                    ? "bg-white text-[#be123c] shadow-xs"
                    : "text-[#55544f] hover:text-[#161614]"
                }`}
              >
                Наивный (ошибка)
              </button>
            </div>
          </div>

          {/* Mobile View: Expandable SKU Cards (no horizontal table scroll, reviews inline!) */}
          <div className="space-y-2.5 md:hidden">
            {mobileSkuList.map((sku) => {
              const isOpen = selectedSku?.product_id === sku.product_id;
              return (
                <div
                  key={sku.product_id}
                  className={`rounded-xl border bg-white transition ${
                    isOpen ? "border-[#161614]" : "border-[#e5e3dc]"
                  }`}
                >
                  <button
                    onClick={() => setSelectedSku(sku)}
                    className="w-full p-3.5 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-num text-sm font-bold text-[#161614]">
                            #{sku.product_id}
                          </span>
                          <span className="rounded bg-[#f4f3ef] px-1.5 py-0.5 text-[10px] font-medium text-[#161614]">
                            {sku.top_defect}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#7f7d75]">
                          {sku.category_label} · ★{sku.avg_rating}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right font-num">
                          <div className="text-xs font-semibold text-[#161614]">
                            {sku.neg}/{sku.n}
                          </div>
                          <div className="text-[10px] text-[#7f7d75]">EB {sku.eb_neg_pct}%</div>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-[#7f7d75]" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[#7f7d75]" />
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5">
                      <div className="relative h-2 w-full rounded-full bg-[#efede7]">
                        <div
                          className={`absolute top-0 h-2 rounded-full ${
                            skuMode === "reliable" ? "bg-[#be123c]/75" : "bg-amber-400"
                          }`}
                          style={{
                            left: `${sku.wilson_lb_pct}%`,
                            width: `${Math.max(4, sku.wilson_ub_pct - sku.wilson_lb_pct)}%`,
                          }}
                        />
                      </div>
                      <div className="mt-1 flex justify-between font-num text-[10px] text-[#7f7d75]">
                        <span className="font-semibold text-[#161614]">
                          95% Wilson LB {sku.wilson_lb_pct}%
                        </span>
                        <span>UB {sku.wilson_ub_pct}%</span>
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-[#efede7] px-3.5 pb-3.5 pt-3 space-y-3">
                      {skuMode === "naive" ? (
                        <div className="rounded-lg border border-rose-200 bg-[#fff1f2] p-2.5 text-[11.5px] leading-relaxed text-[#881337]">
                          <strong>Ловушка n={sku.n}:</strong> реальная доля негатива лежит в
                          широком коридоре [{sku.wilson_lb_pct}% .. {sku.wilson_ub_pct}%].
                        </div>
                      ) : (
                        <div className="rounded-lg border border-emerald-200 bg-[#ecfdf5] p-2.5 text-[11.5px] leading-relaxed text-[#065f46]">
                          <strong>Подтверждённый риск:</strong> нижняя граница Wilson ≥{" "}
                          {sku.wilson_lb_pct}% (EB {sku.eb_neg_pct}% при среднем{" "}
                          {data.meta.prior_neg_rate_pct}%).
                        </div>
                      )}
                      <div className="space-y-2.5">
                        {sku.examples.map((ex, idx) => (
                          <blockquote
                            key={idx}
                            className="border-l-2 border-[#d4d1c7] pl-3 text-xs leading-relaxed text-[#2b2a27]"
                          >
                            <p>«{ex.snippet}»</p>
                            <footer className="mt-0.5 font-num text-[10px] text-[#7f7d75]">
                              ★{ex.rating} · {ex.date}
                            </footer>
                          </blockquote>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {skuList.length > 6 && (
              <button
                onClick={() => setShowAllMobileSkus((v) => !v)}
                className="w-full rounded-lg border border-[#e5e3dc] bg-white py-2 text-xs font-medium text-[#55544f]"
              >
                {showAllMobileSkus ? "Свернуть список" : `Показать все ${skuList.length} SKU`}
              </button>
            )}
          </div>

          {/* Desktop View: Table + Side Inspector */}
          <div className="hidden gap-5 md:grid md:grid-cols-12">
            <div className="overflow-x-auto rounded-xl border border-[#e5e3dc] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:col-span-7">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e5e3dc] bg-[#f7f6f2] text-[#55544f]">
                    <th className="px-4 py-3 font-semibold">SKU / Категория</th>
                    <th className="px-3 py-3 text-right font-semibold">Нег/Всего</th>
                    <th className="px-3 py-3 text-right font-semibold">EB %</th>
                    <th className="px-3 py-3 font-semibold">95% Wilson CI</th>
                    <th className="px-3 py-3 font-semibold">Дефект</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efede7]">
                  {skuList.map((sku) => {
                    const active = selectedSku?.product_id === sku.product_id;
                    return (
                      <tr
                        key={sku.product_id}
                        onClick={() => setSelectedSku(sku)}
                        className={`cursor-pointer transition ${
                          active ? "bg-[#f4f3ef]" : "hover:bg-[#fafaf8]"
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-num font-semibold text-[#161614]">#{sku.product_id}</div>
                          <div className="text-[11px] text-[#7f7d75]">{sku.category_label}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-num text-[#161614]">
                          {sku.neg}/{sku.n}
                        </td>
                        <td className="px-3 py-2.5 text-right font-num font-medium text-[#55544f]">
                          {sku.eb_neg_pct}%
                        </td>
                        <td className="px-3 py-2.5 min-w-[140px]">
                          <div className="relative h-2 w-full rounded-full bg-[#efede7]">
                            <div
                              className={`absolute top-0 h-2 rounded-full ${
                                skuMode === "reliable" ? "bg-[#be123c]/75" : "bg-amber-400"
                              }`}
                              style={{
                                left: `${sku.wilson_lb_pct}%`,
                                width: `${Math.max(4, sku.wilson_ub_pct - sku.wilson_lb_pct)}%`,
                              }}
                            />
                          </div>
                          <div className="mt-1 flex justify-between font-num text-[10px] text-[#7f7d75]">
                            <span className="font-semibold text-[#161614]">LB {sku.wilson_lb_pct}%</span>
                            <span>UB {sku.wilson_ub_pct}%</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="rounded bg-[#f4f3ef] px-2 py-0.5 text-[11px] text-[#161614]">
                            {sku.top_defect}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-[#e5e3dc] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:col-span-5">
              {selectedSku && (
                <>
                  <div className="flex items-start justify-between gap-2 border-b border-[#efede7] pb-3">
                    <div>
                      <div className="font-num text-lg font-bold text-[#161614]">
                        SKU #{selectedSku.product_id}
                      </div>
                      <div className="text-xs text-[#7f7d75]">
                        {selectedSku.category_label} · ★{selectedSku.avg_rating} ({selectedSku.n} отз.)
                      </div>
                    </div>
                    <span className="rounded-md bg-[#f4f3ef] px-2.5 py-1 font-num text-xs font-semibold text-[#161614]">
                      LB {selectedSku.wilson_lb_pct}%
                    </span>
                  </div>

                  {skuMode === "naive" ? (
                    <div className="mt-4 rounded-lg border border-rose-200 bg-[#fff1f2] p-3.5 text-xs leading-relaxed text-[#881337]">
                      <AlertCircle className="mr-1.5 inline h-4 w-4 align-text-bottom text-[#be123c]" />
                      <strong>Статистическая ловушка:</strong> при n={selectedSku.n} реальная доля
                      негатива может быть где угодно в диапазоне [{selectedSku.wilson_lb_pct}% ..{" "}
                      {selectedSku.wilson_ub_pct}%]. Вывод карточки из матрицы по 1–2 отзывам
                      убивает нормальный ассортимент.
                    </div>
                  ) : (
                    <div className="mt-4 rounded-lg border border-emerald-200 bg-[#ecfdf5] p-3.5 text-xs leading-relaxed text-[#065f46]">
                      <CheckCircle2 className="mr-1.5 inline h-4 w-4 align-text-bottom text-[#047857]" />
                      <strong>Подтверждённый риск:</strong> нижняя 95%-я граница Wilson ≥{" "}
                      {selectedSku.wilson_lb_pct}%, Empirical Bayes оценка: {selectedSku.eb_neg_pct}%
                      (при среднем по выборке {data.meta.prior_neg_rate_pct}%). Карточку нужно
                      разбирать в первую очередь.
                    </div>
                  )}

                  <div className="mt-5 space-y-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#7f7d75]">
                      Реальные отзывы по SKU
                    </div>
                    {selectedSku.examples.map((ex, idx) => (
                      <blockquote
                        key={idx}
                        className="border-l-2 border-[#d4d1c7] pl-3.5 text-xs leading-relaxed text-[#2b2a27]"
                      >
                        <p>«{ex.snippet}»</p>
                        <footer className="mt-1 font-num text-[10px] text-[#7f7d75]">
                          ★{ex.rating} · {ex.date}
                        </footer>
                      </blockquote>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Section 4: Methodology & Architecture */}
        <section id="methodology" className="space-y-4 border-t border-[#e5e3dc] pt-7 pb-8 sm:space-y-5 sm:pt-10">
          <div>
            <div className="font-num text-[11px] font-medium text-[#7f7d75] sm:text-xs">
              МЕТОДОЛОГИЯ И СТЕК
            </div>
            <h2 className="mt-0.5 text-xl font-bold tracking-[-0.02em] text-[#161614] sm:mt-1 sm:text-2xl">
              Математическая основа и воспроизводимость
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
            <div className="rounded-xl border border-[#e5e3dc] bg-white p-4 space-y-3 sm:p-6 sm:space-y-4">
              <h3 className="text-sm font-semibold text-[#161614]">Используемые модели</h3>
              <div className="space-y-2.5 text-xs sm:space-y-3">
                <div className="rounded-lg bg-[#f7f6f2] px-3 py-2.5 sm:px-4 sm:py-3">
                  <div className="text-[11px] font-medium text-[#55544f]">
                    Эффективная логистика WB на 1 выкупленный товар
                  </div>
                  <MathBlock
                    tex={String.raw`L_{\text{eff}} = \frac{L_{\text{fwd}} + (1 - b)\,L_{\text{rev}}}{b}`}
                  />
                </div>
                <div className="rounded-lg bg-[#f7f6f2] px-3 py-2.5 sm:px-4 sm:py-3">
                  <div className="text-[11px] font-medium text-[#55544f]">
                    Empirical Bayes Shrinkage (m = {data.meta.eb_prior_strength}, p₀ ={" "}
                    {data.meta.prior_neg_rate_pct}%)
                  </div>
                  <MathBlock tex={String.raw`p_{\text{EB}} = \frac{k + m\,p_0}{n + m}`} />
                </div>
                <div className="rounded-lg bg-[#f7f6f2] px-3 py-2.5 sm:px-4 sm:py-3">
                  <div className="text-[11px] font-medium text-[#55544f]">
                    Нижняя 95%-я граница Wilson (z = 1.96)
                  </div>
                  <MathBlock
                    tex={String.raw`\mathrm{LB} = \frac{\hat{p} + \dfrac{z^2}{2n} - z\sqrt{\dfrac{\hat{p}(1-\hat{p})}{n} + \dfrac{z^2}{4n^2}}}{1 + \dfrac{z^2}{n}}`}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#e5e3dc] bg-white p-4 flex flex-col justify-between space-y-4 sm:p-6">
              <div>
                <h3 className="text-sm font-semibold text-[#161614]">Инженерный пайплайн</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#55544f]">
                  Расчёт полностью воспроизводим и отделён от интерфейса: сырые данные прогоняются
                  Python-пайплайном с контракт-тестами, артефакт собирается в статический Next.js и
                  раздаётся через Caddy (Docker) или GitHub Pages.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-1.5 font-num text-[11px] sm:gap-2">
                  {[
                    "wb_reviews.csv",
                    "Python · scikit-learn",
                    "wb_insights.json",
                    "Next.js 15 Static",
                    "Caddy / GitHub Pages",
                  ].map((step, i, arr) => (
                    <React.Fragment key={step}>
                      <span className="rounded-md border border-[#e5e3dc] bg-[#f7f6f2] px-2 py-1 font-medium text-[#161614] sm:px-2.5 sm:py-1.5">
                        {step}
                      </span>
                      {i < arr.length - 1 && <ArrowRight className="h-3 w-3 text-[#7f7d75] sm:h-3.5 sm:w-3.5" />}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[#efede7] bg-[#fafaf8] p-3 font-num text-[11px] text-[#55544f] sm:p-3.5">
                <div className="whitespace-nowrap">$ make analyze &amp;&amp; make test</div>
                <div className="whitespace-nowrap">$ docker compose up --build  # Caddy :8080</div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
