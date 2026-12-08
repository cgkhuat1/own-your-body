"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dayjs from "dayjs";
import { Loader2, PhoneCall, ChevronRight, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useScrollRestore } from "@/lib/useScrollRestore";
import { WORKOUT_SELECT, flattenPrograms, countDone, plannedPerWeek } from "@/lib/workoutCounts";

type Status = "todo" | "waiting" | "done" | "na";

interface Item {
  id: string;
  name: string;
  status: Status;
  week: number | null;
  weekStart: string | null;
  weekEnd: string | null;
  loggedDays: number;
  wDone: number;
  wPlanned: number | null;
  praise: string | null;
  improve: string | null;
  kolNote: string | null;
  checkedInAt: string | null;
  note: string;
}

const STATUS_META: Record<Status, { label: string; cls: string; order: number }> = {
  todo: { label: "🔴 Chưa đánh giá", cls: "bg-red-50 text-red-700 border-red-200", order: 0 },
  waiting: { label: "🟡 Chờ check-in", cls: "bg-amber-50 text-amber-800 border-amber-200", order: 1 },
  done: { label: "🟢 Đã check-in", cls: "bg-emerald-50 text-emerald-800 border-emerald-200", order: 2 },
  na: { label: "Không có tuần cần check-in", cls: "bg-gray-50 text-gray-500 border-gray-200", order: 3 },
};

const hasData = (r: any) => !!(Number(r.weight) > 0 || Number(r.steps) > 0 || Number(r.calories) > 0 || Number(r.protein) > 0);

export default function CheckinListPage() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [tableMissing, setTableMissing] = useState(false);
  // Nhớ bộ lọc & ô tìm kiếm khi Coach vào 1 khách rồi quay lại
  const [filter, setFilter] = useState<Status | "all">(() => {
    if (typeof window === "undefined") return "all";
    try { return (sessionStorage.getItem("checkin:filter") as Status | "all") || "all"; } catch { return "all"; }
  });
  const [query, setQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    try { return sessionStorage.getItem("checkin:query") || ""; } catch { return ""; }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem("checkin:filter", filter);
      sessionStorage.setItem("checkin:query", query);
    } catch {}
  }, [filter, query]);
  useScrollRestore("coach-checkin", !loading);

  useEffect(() => {
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = "/login"; return; }

      const { data: me } = await supabase.from("users").select("role").eq("id", session.user.id).single();
      let q = supabase.from("users").select("id, full_name, is_active").eq("role", "client").neq("id", session.user.id);
      const role = me?.role?.toLowerCase();
      if (role === "coach" || role === "pt") q = q.eq("assigned_coach_id", session.user.id);
      const { data: users } = await q;
      const active = (users || []).filter(u => u.is_active !== false);
      const ids = active.map(u => u.id);
      if (!ids.length) { setItems([]); setLoading(false); return; }

      const [{ data: profiles }, checkinsRes, { data: progs }] = await Promise.all([
        supabase.from("client_profiles").select("id, coaching_start_date, coaching_duration_weeks").in("id", ids),
        supabase.from("weekly_checkins").select("client_id, week_start, praise, improve, kol_note, checked_in, checked_in_at").in("client_id", ids),
        supabase.from("programs").select(WORKOUT_SELECT).in("client_id", ids),
      ]);
      const allWorkouts = flattenPrograms(progs || []);
      if (checkinsRes.error) setTableMissing(true);
      const checkins = checkinsRes.data || [];

      const today = dayjs().startOf("day");
      // Tuần cần check-in = tuần vừa kết thúc (check-in đầu tuần cho tuần trước)
      const targets = active.map(u => {
        const p = (profiles || []).find(x => x.id === u.id);
        if (!p?.coaching_start_date) return { u, week: null as number | null, start: null as dayjs.Dayjs | null, note: "Chưa cài ngày bắt đầu" };
        const start = dayjs(p.coaching_start_date).startOf("day");
        const currentWeek = Math.floor(today.diff(start, "day") / 7) + 1;
        const duration = p.coaching_duration_weeks || 12;
        const week = currentWeek - 1;
        if (week < 1) return { u, week: null, start: null, note: "Chưa hết tuần đầu tiên" };
        if (week > duration) return { u, week: null, start: null, note: "Đã kết thúc khóa" };
        return { u, week, start: start.add((week - 1) * 7, "day"), note: "" };
      });

      const starts = targets.filter(t => t.start).map(t => t.start!);
      let metrics: any[] = [];
      if (starts.length) {
        const minStart = starts.reduce((a, b) => (a.isBefore(b) ? a : b));
        const { data } = await supabase.from("daily_metrics")
          .select("client_id, date, weight, steps, calories, protein")
          .in("client_id", ids)
          .gte("date", minStart.format("YYYY-MM-DD"))
          .lte("date", today.format("YYYY-MM-DD"));
        metrics = data || [];
      }

      const list: Item[] = targets.map(({ u, week, start, note }) => {
        const base = { id: u.id, name: u.full_name || "Học viên", week, note, praise: null, improve: null, kolNote: null, checkedInAt: null, loggedDays: 0, wDone: 0, wPlanned: null as number | null };
        if (!week || !start) return { ...base, status: "na" as Status, weekStart: null, weekEnd: null };
        const ws = start.format("YYYY-MM-DD");
        const we = start.add(6, "day").format("YYYY-MM-DD");
        const c = checkins.find(x => x.client_id === u.id && x.week_start === ws);
        const logged = metrics.filter(m => m.client_id === u.id && m.date >= ws && m.date <= we && hasData(m)).length;
        const ws_ = allWorkouts.filter(w => w.clientId === u.id);
        const wDone = countDone(ws_, ws, we);
        const wPlanned = plannedPerWeek(ws_, we);
        const status: Status = c?.checked_in ? "done" : (c?.praise || c?.improve) ? "waiting" : "todo";
        return { ...base, status, weekStart: ws, weekEnd: we, loggedDays: logged, wDone, wPlanned, praise: c?.praise ?? null, improve: c?.improve ?? null, kolNote: c?.kol_note ?? null, checkedInAt: c?.checked_in_at ?? null };
      });

      list.sort((a, b) => STATUS_META[a.status].order - STATUS_META[b.status].order || a.name.localeCompare(b.name, "vi"));
      setItems(list);
      setLoading(false);
    };
    load();
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = { todo: 0, waiting: 0, done: 0, na: 0 };
    items.forEach(i => { c[i.status]++; });
    return c;
  }, [items]);

  const shown = items.filter(i => (filter === "all" || i.status === filter) && i.name.toLowerCase().includes(query.toLowerCase()));

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-brand-paper"><Loader2 className="animate-spin text-brand-moss" size={28} /></div>;
  }

  return (
    <main className="flex-1 p-6 md:p-10 max-w-5xl mx-auto w-full">
      <header className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-brand-moss flex items-center gap-2"><PhoneCall size={26} /> Check-in tuần</h1>
        <p className="text-sm text-brand-moss/60 mt-1">Đánh giá tuần vừa kết thúc của từng khách. Coach viết đánh giá, KOL đọc rồi check-in với khách.</p>
      </header>

      {tableMissing && (
        <div className="mb-6 bg-orange-50 border border-orange-200 p-4 rounded-xl text-orange-800 text-sm font-semibold">
          ⚠️ Chưa bật được Check-in: cần chạy file <code>sql/01_weekly_checkins.sql</code> trong Supabase của OYB.
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-3 mb-6">
        <div className="flex flex-wrap gap-2">
          {([["all", `Tất cả (${items.length})`], ["todo", `🔴 Chưa đánh giá (${counts.todo})`], ["waiting", `🟡 Chờ check-in (${counts.waiting})`], ["done", `🟢 Đã check-in (${counts.done})`]] as [Status | "all", string][]).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${filter === key ? "bg-brand-moss text-white border-brand-moss" : "bg-white text-brand-moss border-brand-line hover:bg-brand-sand/30"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex-1 bg-white rounded-xl border border-brand-line flex items-center px-3 md:max-w-xs md:ml-auto">
          <Search size={16} className="text-brand-moss/40" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm khách..." className="flex-1 p-2 outline-none text-sm bg-transparent" />
        </div>
      </div>

      <div className="space-y-3">
        {shown.length === 0 && (
          <div className="py-16 text-center text-brand-moss/50 bg-white rounded-2xl border border-dashed border-brand-line font-bold">Không có khách nào.</div>
        )}
        {shown.map(i => {
          const meta = STATUS_META[i.status];
          const inner = (
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-lg text-brand-moss">{i.name}</h3>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${meta.cls}`}>{i.status === "na" ? i.note : meta.label}</span>
                </div>
                {i.week && (
                  <p className="text-xs font-semibold text-brand-moss/60 mt-0.5">
                    Tuần {i.week} · {dayjs(i.weekStart).format("DD/MM")}–{dayjs(i.weekEnd).format("DD/MM")} · Nhập {i.loggedDays}/7 ngày · Tập {i.wPlanned ? `${i.wDone}/${i.wPlanned}` : i.wDone} buổi
                    {i.checkedInAt && ` · Check-in lúc ${dayjs(i.checkedInAt).format("DD/MM HH:mm")}`}
                  </p>
                )}
                {(i.praise || i.improve) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-3">
                    {i.praise && (
                      <div className="text-sm text-emerald-900 bg-emerald-50 border border-emerald-100 rounded-lg p-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 mb-1">👏 Khen</p>
                        <p className="whitespace-pre-line line-clamp-3">{i.praise}</p>
                      </div>
                    )}
                    {i.improve && (
                      <div className="text-sm text-amber-900 bg-amber-50 border border-amber-100 rounded-lg p-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-amber-700 mb-1">🎯 Tuần tới cần cải thiện</p>
                        <p className="whitespace-pre-line line-clamp-3">{i.improve}</p>
                      </div>
                    )}
                  </div>
                )}
                {i.week && (
                  <div className="mt-2 text-sm text-brand-mossDeep bg-brand-paper border border-brand-line rounded-lg p-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-brand-moss mb-1.5">🔒 Ghi chú cho KOL</p>
                    <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 rounded-md bg-brand-sand/50 border-l-4 border-brand-moss text-[11px] font-bold">
                      <span className="font-black uppercase tracking-wider text-[10px] text-brand-moss mr-1">Framework:</span>
                      {["💭 Feeling", "👏 Làm tốt", "⚠️ Chưa tốt", "🎯 Hành động tuần tới"].map((step, k) => (
                        <span key={step} className="flex items-center gap-1.5">
                          {k > 0 && <span className="text-brand-moss/50">→</span>}
                          <span className="px-1.5 py-0.5 rounded bg-white border border-brand-line">{step}</span>
                        </span>
                      ))}
                    </div>
                    {i.kolNote
                      ? <p className="whitespace-pre-line line-clamp-4 mt-2">{i.kolNote}</p>
                      : <p className="text-xs italic text-brand-moss/40 mt-2">Chưa có ghi chú.</p>}
                  </div>
                )}
              </div>
              {i.week && <ChevronRight className="text-brand-moss/40 mt-1 flex-shrink-0" size={20} />}
            </div>
          );
          return i.week ? (
            <Link key={i.id} href={`/coach/clients/${i.id}/metrics?tab=tracking&week=${i.week}`} className="block bg-white p-4 rounded-2xl border border-brand-line shadow-sm hover:shadow-md hover:border-brand-moss/40 transition-all">
              {inner}
            </Link>
          ) : (
            <div key={i.id} className="bg-white/60 p-4 rounded-2xl border border-brand-line">{inner}</div>
          );
        })}
      </div>
    </main>
  );
}
