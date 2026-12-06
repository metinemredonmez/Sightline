import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { ApprovalCard } from "@/lib/types";
import { ApprovalsView } from "./view";

export const metadata: Metadata = { title: "Onaylar" };

export default async function ApprovalsPage() {
  return <ApprovalsView items={await load<ApprovalCard[]>("/approvals")} />;
}
