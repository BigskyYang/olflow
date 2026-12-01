import type { Metadata, Viewport } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { LangProvider } from "@/components/LangProvider";

export const metadata: Metadata = {
  title: { default: "OLFLOW · 올림픽공원 퇴장 혼잡 분산", template: "%s · OLFLOW" },
  description: "올림픽공원 공연 후 출차 혼잡을 15분 단위·출구별로 예보하고, 늦게 출발하도록 공원 즐길거리를 추천합니다.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1E3A8A",
};

// Root shell only. Chrome (header/footer) lives in route-group layouts so the
// signage screen can render without any app UI.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <LangProvider>{children}</LangProvider>
      </body>
    </html>
  );
}
