import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Экономика возвратов и дефектов Wildberries — B2C Case Study",
  description:
    "Инженерный разбор 27 248 реальных отзывов Wildberries: матрица дефектов по категориям, скрытый налог на логистику, Empirical Bayes скоринг SKU и юнит-экономика фиксов.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <body className="antialiased selection:bg-stone-900 selection:text-white">
        {children}
      </body>
    </html>
  );
}
