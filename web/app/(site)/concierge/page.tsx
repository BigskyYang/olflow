import type { Metadata } from "next";
import { ChatBox } from "@/components/ChatBox";

export const metadata: Metadata = { title: "AI 안내" };

export default function ConciergePage() {
  return <ChatBox />;
}
