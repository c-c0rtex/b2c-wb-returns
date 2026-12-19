import fs from "fs";
import path from "path";
import Dashboard from "@/components/Dashboard";
import type { WbInsightsData } from "@/types/insights";

export default function HomePage() {
  const filePath = path.join(process.cwd(), "public", "data", "wb_insights.json");
  const raw = fs.readFileSync(filePath, "utf-8");
  const data: WbInsightsData = JSON.parse(raw);

  return <Dashboard data={data} />;
}
