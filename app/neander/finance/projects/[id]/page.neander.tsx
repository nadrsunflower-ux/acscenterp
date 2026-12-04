"use client";

// 재무 › 프로젝트 손익 — 상세. 화면은 프로젝트 워크스페이스(재무 권한자)와 같은 부품이다.
import { useParams } from "next/navigation";
import { ProjectDetailEditor } from "@/components/neander/finance/ProjectDetailEditor";

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  return <ProjectDetailEditor key={id} id={id} />;
}
