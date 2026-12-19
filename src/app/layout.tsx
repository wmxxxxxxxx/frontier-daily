import type { Metadata } from "next";
import "./globals.css";
import { UiProvider } from "@/components/UiContext";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Frontier Daily · 前沿日报",
  description:
    "高信噪比的中文技术情报聚合应用 — 每天 5 分钟掌握模型榜单、前沿论文、GitHub 飙升项目与社区热议",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="min-h-screen bg-canvas text-ink font-sans">
        <UiProvider>
          <AppShell>{children}</AppShell>
        </UiProvider>
      </body>
    </html>
  );
}
