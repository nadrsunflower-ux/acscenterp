// 팀 일정(neander_schedules) 실시간 구독 — 장비를 시간으로 세는 화면들(프로젝트 목록 · 상세 · 재무 달력)이 같이 쓴다
import { useEffect, useState } from "react";
import { subscribeSchedules } from "@/lib/neander/db/schedules";
import type { Schedule } from "@/lib/neander/types";

export function useTeamSchedules(): Schedule[] {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  useEffect(() => subscribeSchedules(setSchedules), []);
  return schedules;
}
