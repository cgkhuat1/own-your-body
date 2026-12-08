"use client";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import dayjs from "dayjs";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { ArrowLeft, Loader2, TrendingUp, Ruler, Gamepad2, CalendarDays, Save, CheckCircle, ChevronDown, ChevronRight, Sparkles, PhoneCall } from "lucide-react";
import { supabase } from "@/lib/supabase";
import BodyMeasurementsTable from "@/components/BodyMeasurementsTable";
import { useGoBack } from "@/lib/useGoBack";
import { WORKOUT_SELECT, flattenPrograms, countDone, doneByDate, plannedPerWeek, type WorkoutLite } from "@/lib/workoutCounts";

type Tab = "weight" | "measurements" | "tracking";
type Tone = "good" | "warn" | "bad" | "none";

const WEEKDAY_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

const TONE_CLASS: Record<Tone, string> = {
  good: "bg-emerald-100 text-emerald-800",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-red-100 text-red-800",
  none: "text-gray-700",
};

const num = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

const fmtInt = (v: number | null) => (v === null ? "–" : Math.round(v).toLocaleString("vi-VN"));
const fmtW = (v: number | null) => (v === null ? "–" : v.toFixed(1));

// ===== Đánh giá màu theo mục tiêu (giữ cùng ngưỡng với bảng cũ) =====
const stepTone = (v: number | null, t: number | null): Tone => {
  if (!v || !t) return "none";
  const r = v / t;
  return r >= 1 ? "good" : r >= 0.8 ? "warn" : "bad";
};
const calTone = (v: number | null, t: number | null, goal: string): Tone => {
  if (!v || !t) return "none";
  const r = v / t;
  if (r >= 0.9 && r <= 1.1) return "good";
  if (goal === "cut" && r >= 0.8 && r < 0.9) return "warn";
  if (goal === "bulk" && r > 1.1 && r <= 1.2) return "warn";
  return "bad";
};
const proTone = (v: number | null, t: number | null): Tone => {
  if (!v || !t) return "none";
  const r = v / t;
  return r >= 0.95 ? "good" : r >= 0.8 ? "warn" : "bad";
};
const daysTone = (logged: number, total: number): Tone => {
  if (total === 0) return "none";
  return logged >= Math.min(6, total) ? "good" : logged >= Math.min(4, total) ? "warn" : "bad";
};

// Buổi tập: đủ = xanh, thiếu 1 = vàng, thiếu nhiều = đỏ. Tuần đang chạy chưa đủ thì không tô (chưa hết tuần).
const workoutTone = (done: number, planned: number | null, inProgress = false): Tone => {
  if (!planned) return "none";
  if (done >= planned) return "good";
  if (inProgress) return "none";
  return done >= planned - 1 && done > 0 ? "warn" : "bad";
};
const fmtWorkouts = (done: number, planned: number | null) => (planned ? `${done}/${planned}` : String(done));

interface DayRow {
  date: dayjs.Dayjs;
  dateStr: string;
  row: any | null;
}

interface WeekStats {
  week: number;
  start: dayjs.Dayjs;
  end: dayjs.Dayjs;
  isFuture: boolean;
  isCurrent: boolean;
  elapsedDays: number; // số ngày đã trôi qua trong tuần (tối đa 7)
  days: DayRow[];
  loggedDays: number;
  weight: number | null;
  steps: number | null;
  cal: number | null;
  pro: number | null;
  tSteps: number | null;
  tCal: number | null;
  tPro: number | null;
  wDone: number; // số buổi đã tập trong tuần
  wPlanned: number | null; // số buổi cần tập/tuần
}

function computeStats(days: DayRow[], profile: any) {
  const w: number[] = [], s: number[] = [], c: number[] = [], p: number[] = [];
  const ts: number[] = [], tc: number[] = [], tp: number[] = [];
  let logged = 0;
  days.forEach(({ row }) => {
    if (!row) return;
    const wv = num(row.weight), sv = num(row.steps), cv = num(row.calories), pv = num(row.protein);
    if (wv || sv || cv || pv) logged++;
    if (wv) w.push(wv);
    if (sv) { s.push(sv); const t = num(row.target_steps) ?? num(profile.target_steps); if (t) ts.push(t); }
    if (cv) { c.push(cv); const t = num(row.target_calories) ?? num(profile.target_calories); if (t) tc.push(t); }
    if (pv) { p.push(pv); const t = num(row.target_protein) ?? num(profile.target_protein); if (t) tp.push(t); }
  });
  return {
    loggedDays: logged,
    weight: avg(w), steps: avg(s), cal: avg(c), pro: avg(p),
    tSteps: avg(ts) ?? num(profile.target_steps),
    tCal: avg(tc) ?? num(profile.target_calories),
    tPro: avg(tp) ?? num(profile.target_protein),
  };
}

// Mũi tên so với tuần trước. goodWhenUp: true = tăng là tốt, false = giảm là tốt, null = trung tính
function Delta({ cur, prev, decimals = 0, goodWhenUp, onDark = false }: { cur: number | null; prev: number | null; decimals?: number; goodWhenUp: boolean | null; onDark?: boolean }) {
  if (cur === null || prev === null) return null;
  const d = cur - prev;
  const shown = decimals ? d.toFixed(decimals) : Math.round(d).toLocaleString("vi-VN");
  if (Math.abs(d) < (decimals ? 0.05 : 1)) return <span className={`ml-1 text-[10px] font-bold ${onDark ? "text-white/60" : "text-gray-400"}`}>=</span>;
  const up = d > 0;
  const color = goodWhenUp === null
    ? (onDark ? "text-white/70" : "text-gray-500")
    : up === goodWhenUp ? (onDark ? "text-emerald-300" : "text-emerald-600") : (onDark ? "text-red-300" : "text-red-500");
  return <span className={`ml-1 text-[10px] font-black ${color}`}>{up ? "↑" : "↓"}{up ? "+" : ""}{shown}</span>;
}

interface CellProps { value: string; tone: Tone; children?: React.ReactNode; onDark?: boolean }

function CellBox({ value, tone, children, onDark = false }: CellProps) {
  const cls = onDark && tone === "none" ? "text-white" : TONE_CLASS[tone];
  return (
    <div className={`py-1.5 px-1 rounded-md font-bold whitespace-nowrap ${cls}`}>
      {value}
      {children}
    </div>
  );
}

function Cell(props: CellProps) {
  return <td className="p-1 text-center"><CellBox {...props} /></td>;
}

// ===== KHUNG CHECK-IN TUẦN =====
interface CheckinRow {
  id?: string;
  client_id: string;
  week_start: string;
  praise: string | null;
  improve: string | null;
  kol_note: string | null;
  checked_in: boolean;
  checked_in_at: string | null;
  client_feedback: string | null;
}

const toBullets = (arr: string[]) => arr.map(t => `- ${t}`).join("\n");

function CheckinPanel({ clientId, clientName, weekNumber, weekStart, row, suggestion, tableMissing, onSaved }: {
  clientId: string;
  clientName: string;
  weekNumber: number;
  weekStart: string;
  row: CheckinRow | undefined;
  suggestion: { good: string[]; improve: string[] };
  tableMissing: boolean;
  onSaved: (r: CheckinRow) => void;
}) {
  const [praise, setPraise] = useState(row?.praise || "");
  const [improve, setImprove] = useState(row?.improve || "");
  const [kolNote, setKolNote] = useState(row?.kol_note || "");
  const [checkedIn, setCheckedIn] = useState(!!row?.checked_in);
  const [feedback, setFeedback] = useState(row?.client_feedback || "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(""), 2500); };

  const fillSuggestion = () => {
    if ((praise.trim() || improve.trim()) && !window.confirm("Ghi đè nội dung đang có bằng gợi ý tự động?")) return;
    setPraise(toBullets(suggestion.good));
    setImprove(toBullets(suggestion.improve));
  };

  const save = async (nextChecked = checkedIn) => {
    setSaving(true);
    const payload = {
      client_id: clientId,
      week_start: weekStart,
      praise: praise.trim() || null,
      improve: improve.trim() || null,
      kol_note: kolNote.trim() || null,
      checked_in: nextChecked,
      checked_in_at: nextChecked ? (row?.checked_in && row.checked_in_at ? row.checked_in_at : new Date().toISOString()) : null,
      client_feedback: feedback.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from("weekly_checkins").upsert(payload, { onConflict: "client_id,week_start" }).select().single();
    setSaving(false);
    if (error) {
      alert("Lỗi lưu check-in: " + error.message);
      return;
    }
    setCheckedIn(nextChecked);
    onSaved(data as CheckinRow);
    flash(nextChecked && !row?.checked_in ? "Đã đánh dấu check-in!" : "Đã lưu!");
  };

  if (tableMissing) {
    return (
      <div className="mt-3 bg-orange-50 border border-orange-200 rounded-xl p-3 text-sm font-semibold text-orange-800">
        ⚠️ Chưa bật được Check-in: cần chạy file <code>sql/01_weekly_checkins.sql</code> trong Supabase của OYB.
      </div>
    );
  }

  const areaCls = "w-full bg-white border border-brand-line rounded-lg p-2.5 text-sm outline-none focus:border-brand-moss resize-y";

  return (
    <div className="mt-3 bg-white rounded-2xl border-2 border-brand-moss/40 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-brand-moss/10 border-b border-brand-line">
        <h3 className="font-black text-brand-mossDeep flex items-center gap-2 text-sm uppercase tracking-wider">
          <PhoneCall size={16} /> Check-in tuần {weekNumber}
          {checkedIn
            ? <span className="normal-case tracking-normal text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">🟢 Đã check-in{row?.checked_in_at ? ` ${dayjs(row.checked_in_at).format("DD/MM HH:mm")}` : ""}</span>
            : (row?.praise || row?.improve)
              ? <span className="normal-case tracking-normal text-[11px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">🟡 Chờ check-in</span>
              : <span className="normal-case tracking-normal text-[11px] font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">🔴 Chưa đánh giá</span>}
        </h3>
        <div className="flex items-center gap-2">
          {msg && <span className="text-xs font-bold text-emerald-700 flex items-center gap-1"><CheckCircle size={14} /> {msg}</span>}
          <button onClick={fillSuggestion} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-brand-line bg-white text-xs font-bold text-brand-moss hover:bg-brand-sand/40">
            <Sparkles size={13} /> Lấy gợi ý tự động
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-brand-moss/60 mb-2">Đánh giá chuyên môn của Coach</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-bold text-emerald-700 mb-1">👏 Khen: điều khách làm tốt</span>
              <textarea rows={4} value={praise} onChange={e => setPraise(e.target.value)} className={areaCls} placeholder="VD: Nhập đủ 7/7 ngày, bước chân vượt mục tiêu..." />
            </label>
            <label className="block">
              <span className="block text-xs font-bold text-amber-700 mb-1">🎯 Tuần tới cần cải thiện</span>
              <textarea rows={4} value={improve} onChange={e => setImprove(e.target.value)} className={areaCls} placeholder="VD: Calo cuối tuần vượt, ưu tiên thêm đạm bữa sáng..." />
            </label>
          </div>
          <label className="block mt-3">
            <span className="block text-xs font-bold text-brand-mossDeep">🔒 Ghi chú riêng cho KOL</span>
            <span className="flex flex-wrap items-center gap-1.5 mt-1.5 mb-2 px-3 py-2 rounded-lg bg-brand-sand/50 border-l-4 border-brand-moss text-xs font-bold text-brand-mossDeep">
              <span className="font-black uppercase tracking-wider text-[10px] text-brand-moss mr-1">Framework check-in:</span>
              {["💭 Feeling", "👏 Những gì client làm tốt", "⚠️ Những gì chưa tốt", "🎯 Hành động cần tập trung cho tuần tới"].map((step, i) => (
                <span key={step} className="flex items-center gap-1.5">
                  {i > 0 && <span className="text-brand-moss/50">→</span>}
                  <span className="px-2 py-0.5 rounded-md bg-white border border-brand-line shadow-sm">{step}</span>
                </span>
              ))}
            </span>
            <textarea rows={2} value={kolNote} onChange={e => setKolNote(e.target.value)} className={`${areaCls} bg-brand-paper`} placeholder="VD: Khách đang nản vì cân chững, nói nhẹ nhàng, nhấn mạnh số đo eo đã giảm..." />
          </label>
        </div>

        <div className="pt-3 border-t border-brand-line">
          <p className="text-[10px] font-black uppercase tracking-wider text-brand-moss/60 mb-2">Phần của KOL</p>
          <label className="block">
            <span className="block text-xs font-bold text-brand-mossDeep mb-1">☎️ Khách phản hồi gì</span>
            <textarea rows={2} value={feedback} onChange={e => setFeedback(e.target.value)} className={areaCls} placeholder="VD: Khách nói tuần này đi công tác, hứa tuần sau ăn đúng hơn..." />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button onClick={() => save()} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-xl border border-brand-moss text-brand-moss font-bold text-sm hover:bg-brand-moss/10 disabled:opacity-60">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Lưu
          </button>
          <button
            onClick={() => save(!checkedIn)}
            disabled={saving}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm shadow-sm disabled:opacity-60 ${checkedIn ? "bg-gray-100 text-gray-600 hover:bg-gray-200" : "bg-brand-moss text-white hover:bg-brand-mossDeep"}`}
          >
            <PhoneCall size={16} /> {checkedIn ? "Bỏ đánh dấu check-in" : "Lưu & đánh dấu Đã check-in"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Độ rộng cột dùng chung cho bảng tuần và khối tuần đang mở, để các cột thẳng hàng
const WEEK_GRID = "grid grid-cols-[18%_repeat(6,minmax(0,1fr))]";

function MetricsInner() {
  const params = useParams();
  const router = useRouter();
  const goBack = useGoBack("/coach");
  const searchParams = useSearchParams();
  const clientId = params.id as string;

  const initialTab = (searchParams.get("tab") as Tab) || "weight";
  const weekParam = parseInt(searchParams.get("week") || "", 10);

  const [tab, setTab] = useState<Tab>(["weight", "measurements", "tracking"].includes(initialTab) ? initialTab : "weight");
  const [loading, setLoading] = useState(true);
  const [clientName, setClientName] = useState("Học viên");
  const [profile, setProfile] = useState<any>(null);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [checkins, setCheckins] = useState<Record<string, CheckinRow>>({});
  const [checkinTableMissing, setCheckinTableMissing] = useState(false);
  const [workouts, setWorkouts] = useState<WorkoutLite[]>([]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [{ data: u }, { data: p }, { data: m }, { data: progs }] = await Promise.all([
        supabase.from("users").select("full_name").eq("id", clientId).single(),
        supabase.from("client_profiles").select("*").eq("id", clientId).single(),
        supabase.from("daily_metrics").select("*").eq("client_id", clientId).order("date", { ascending: true }),
        supabase.from("programs").select(WORKOUT_SELECT).eq("client_id", clientId),
      ]);
      setWorkouts(flattenPrograms(progs || []));
      if (u?.full_name) setClientName(u.full_name);
      setProfile({
        tracking_level: 1,
        goal_type: "cut",
        coaching_duration_weeks: 12,
        ...(p || {}),
        coaching_start_date: p?.coaching_start_date || "",
      });
      setMetrics(m || []);

      // Check-in tuần (bảng weekly_checkins)
      const { data: c, error: cErr } = await supabase.from("weekly_checkins").select("*").eq("client_id", clientId);
      if (cErr) {
        setCheckinTableMissing(true);
      } else {
        const map: Record<string, CheckinRow> = {};
        (c || []).forEach((r: any) => { map[r.week_start] = r; });
        setCheckins(map);
      }
      setLoading(false);
    };
    load();
  }, [clientId]);

  const durationWeeks: number = profile?.coaching_duration_weeks || 12;

  const currentWeek = useMemo(() => {
    if (!profile?.coaching_start_date) return 1;
    const diff = dayjs().startOf("day").diff(dayjs(profile.coaching_start_date).startOf("day"), "day");
    return diff >= 0 ? Math.floor(diff / 7) + 1 : 0;
  }, [profile?.coaching_start_date]);

  // Mặc định bung tuần hiện tại
  useEffect(() => {
    if (initialTab === "tracking" && Number.isFinite(weekParam) && weekParam > 0) {
      setExpanded(new Set([weekParam]));
      setTimeout(() => document.getElementById(`week-${weekParam}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
      return;
    }
    if (currentWeek >= 1) setExpanded(new Set([Math.min(currentWeek, durationWeeks)]));
  }, [currentWeek, durationWeeks]);

  // ===== Biểu đồ cân nặng trung bình tuần =====
  const chart = useMemo(() => {
    const ws = metrics.filter(m => num(m.weight));
    if (!ws.length) return { data: [] as any[], domain: ["auto", "auto"] as any[] };
    let start = profile?.coaching_start_date ? dayjs(profile.coaching_start_date).startOf("day") : dayjs(ws[0].date).startOf("day");
    if (dayjs(ws[0].date).startOf("day").isBefore(start)) start = dayjs(ws[0].date).startOf("day");
    const map: Record<number, number[]> = {};
    let min = Infinity, max = -Infinity;
    ws.forEach(m => {
      const w = num(m.weight)!;
      const idx = Math.floor(dayjs(m.date).startOf("day").diff(start, "day") / 7) + 1;
      (map[idx] ||= []).push(w);
      min = Math.min(min, w); max = Math.max(max, w);
    });
    const data = Object.keys(map).map(Number).sort((a, b) => a - b).map(k => ({ name: `T${k}`, weight: parseFloat(avg(map[k])!.toFixed(1)) }));
    return { data, domain: [Math.max(0, Math.floor(min - 3)), Math.ceil(max + 3)] };
  }, [metrics, profile?.coaching_start_date]);

  // ===== Thống kê từng tuần =====
  const weeks: WeekStats[] = useMemo(() => {
    if (!profile?.coaching_start_date) return [];
    const byDate: Record<string, any> = {};
    metrics.forEach(m => { byDate[m.date] = m; });
    const start = dayjs(profile.coaching_start_date).startOf("day");
    const today = dayjs().startOf("day");
    return Array.from({ length: durationWeeks }, (_, i) => {
      const wStart = start.add(i * 7, "day");
      const days: DayRow[] = Array.from({ length: 7 }, (_, d) => {
        const date = wStart.add(d, "day");
        const dateStr = date.format("YYYY-MM-DD");
        return { date, dateStr, row: byDate[dateStr] || null };
      });
      // Số ngày đã qua: hôm nay chỉ tính khi khách đã nhập (ngày chưa hết thì không trừ điểm)
      const daysBeforeToday = Math.max(0, Math.min(7, today.diff(wStart, "day")));
      const todayIdx = today.diff(wStart, "day");
      const todayRow = todayIdx >= 0 && todayIdx < 7 ? days[todayIdx].row : null;
      const todayLogged = !!todayRow && !!(num(todayRow.weight) || num(todayRow.steps) || num(todayRow.calories) || num(todayRow.protein));
      const elapsed = daysBeforeToday + (todayLogged ? 1 : 0);
      const endStr = wStart.add(6, "day").format("YYYY-MM-DD");
      return {
        week: i + 1,
        start: wStart,
        end: wStart.add(6, "day"),
        isFuture: wStart.isAfter(today),
        isCurrent: i + 1 === currentWeek,
        elapsedDays: elapsed,
        days,
        ...computeStats(days, profile),
        wDone: countDone(workouts, wStart.format("YYYY-MM-DD"), endStr),
        wPlanned: plannedPerWeek(workouts, endStr),
      };
    });
  }, [metrics, profile, durationWeeks, currentWeek, workouts]);

  const workoutsPerDay = useMemo(() => doneByDate(workouts), [workouts]);

  const overall = useMemo(() => {
    const past = weeks.filter(w => !w.isFuture);
    const days = past.flatMap(w => w.days.slice(0, w.elapsedDays));
    // Buổi tập toàn khóa: các tuần đã kết thúc + tuần đang chạy (chỉ cộng số đã tập)
    const wDone = past.reduce((a, w) => a + w.wDone, 0);
    const wPlanned = past.reduce((a, w) => a + (w.isCurrent ? Math.min(w.wDone, w.wPlanned ?? 0) : (w.wPlanned ?? 0)), 0) || null;
    return { ...computeStats(days, profile || {}), totalDays: days.length, wDone, wPlanned };
  }, [weeks, profile]);

  const goal: string = profile?.goal_type || "cut";
  const level: number = profile?.tracking_level || 1;
  const weightGoodWhenUp = goal === "cut" ? false : goal === "bulk" ? true : null;

  // ===== Nhận xét tự động cho 1 tuần =====
  const buildFeedback = (w: WeekStats, prev: WeekStats | undefined) => {
    const good: string[] = [];
    const improve: string[] = [];
    const total = w.elapsedDays;
    if (total === 0) return { good, improve };

    if (w.loggedDays >= Math.min(6, total)) good.push(`Nhập đều ${w.loggedDays}/${total} ngày`);
    else improve.push(`Chỉ nhập ${w.loggedDays}/${total} ngày`);

    if (w.weight !== null && prev?.weight != null) {
      const d = w.weight - prev.weight;
      const ds = `${d > 0 ? "+" : ""}${d.toFixed(1)}`;
      if (goal === "cut") {
        if (d <= -0.1) good.push(`Cân TB giảm ${ds}`);
        else if (d >= 0.2) improve.push(`Cân TB tăng ${ds} (đang giảm mỡ)`);
      } else if (goal === "bulk") {
        if (d >= 0.1) good.push(`Cân TB tăng ${ds}`);
        else if (d <= -0.2) improve.push(`Cân TB giảm ${ds} (đang tăng cân)`);
      }
    }

    if (w.wPlanned) {
      if (w.wDone >= w.wPlanned) good.push(`Tập đủ ${w.wDone}/${w.wPlanned} buổi`);
      else if (!w.isCurrent) improve.push(`Mới tập ${w.wDone}/${w.wPlanned} buổi`);
    }

    if (level >= 2 && w.steps !== null && w.tSteps) {
      const pct = Math.round((w.steps / w.tSteps) * 100);
      const vsPrev = prev?.steps != null ? Math.round(w.steps - prev.steps) : null;
      const extra = vsPrev && vsPrev > 0 ? `, tăng ${vsPrev.toLocaleString("vi-VN")}/ngày` : "";
      const tone = stepTone(w.steps, w.tSteps);
      if (tone === "good") good.push(`Bước chân đạt ${pct}%${extra}`);
      else improve.push(`Bước chân mới đạt ${pct}% mục tiêu`);
    }

    if (level >= 3 && w.cal !== null && w.tCal) {
      const pct = Math.round((w.cal / w.tCal) * 100);
      const tone = calTone(w.cal, w.tCal, goal);
      if (tone === "good") good.push(`Calo sát mục tiêu (${pct}%)`);
      else improve.push(pct > 100 ? `Calo vượt ${pct - 100}%` : `Calo thiếu ${100 - pct}%`);
    }

    if (level >= 3 && w.pro !== null && w.tPro) {
      const pct = Math.round((w.pro / w.tPro) * 100);
      const tone = proTone(w.pro, w.tPro);
      if (tone === "good") good.push(`Đạm đạt ${pct}%`);
      else improve.push(`Đạm mới đạt ${pct}%`);
    }
    return { good, improve };
  };

  const toggleWeek = (n: number) => {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(n) ? next.delete(n) : next.add(n);
      return next;
    });
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    const { error } = await supabase.from("client_profiles").upsert({
      id: clientId,
      tracking_level: profile.tracking_level,
      goal_type: profile.goal_type,
      target_weight_num: num(profile.target_weight_num),
      target_steps: num(profile.target_steps),
      target_calories: num(profile.target_calories),
      target_protein: num(profile.target_protein),
      coaching_start_date: profile.coaching_start_date || null,
      coaching_duration_weeks: profile.coaching_duration_weeks || 12,
    }, { onConflict: "id" });
    setSaving(false);
    if (error) {
      alert("Lỗi: " + error.message);
      return;
    }
    setSavedMessage("Đã lưu cài đặt!");
    setTimeout(() => setSavedMessage(""), 3000);
  };

  const changeTab = (t: Tab) => {
    setTab(t);
    router.replace(`/coach/clients/${clientId}/metrics?tab=${t}`, { scroll: false });
  };

  if (loading || !profile) {
    return <div className="min-h-screen bg-brand-paper flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-brand-sage" /></div>;
  }

  const inputCls = "w-full bg-white border border-gray-200 rounded-lg p-2 outline-none focus:border-brand-sage font-bold text-gray-800 text-sm";

  return (
    <div className="min-h-screen bg-brand-paper">
      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5 pb-24">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <button onClick={goBack} className="p-2 bg-white border border-brand-line rounded-full hover:bg-brand-sand/40">
              <ArrowLeft className="w-5 h-5 text-brand-moss" />
            </button>
            <div>
              <h1 className="text-2xl font-black text-brand-moss">Chỉ số</h1>
              <p className="text-sm font-semibold text-brand-moss/60">Học viên: {clientName}</p>
            </div>
          </div>
          <div className="inline-flex p-1 bg-white rounded-xl border border-brand-line text-xs font-bold shadow-sm self-start md:self-auto">
            {([
              ["weight", "Cân nặng", <TrendingUp key="i" size={14} />],
              ["measurements", "Số đo 6 vòng", <Ruler key="i" size={14} />],
              ["tracking", "Tracking", <Gamepad2 key="i" size={14} />],
            ] as [Tab, string, React.ReactNode][]).map(([key, label, icon]) => (
              <button
                key={key}
                onClick={() => changeTab(key)}
                className={`px-3 py-2 rounded-lg flex items-center gap-1.5 transition-all ${tab === key ? "bg-brand-moss text-white shadow-sm" : "text-brand-moss/60 hover:text-brand-moss"}`}
              >
                {icon} {label}
              </button>
            ))}
          </div>
        </div>

        {/* ===== TAB CÂN NẶNG ===== */}
        {tab === "weight" && (
          <div className="bg-white p-5 rounded-2xl border border-brand-line shadow-sm">
            <h2 className="text-sm font-bold text-brand-moss">Biểu đồ Cân nặng Trung bình tuần</h2>
            <p className="text-xs text-brand-moss/60 mb-4">Theo dõi xu hướng cân nặng qua từng tuần</p>
            {chart.data.length > 0 ? (
              <div className="h-[320px] w-full -ml-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart.data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "#6B7280", fontWeight: "bold" }} dy={10} />
                    <YAxis domain={chart.domain} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "#6B7280", fontWeight: "bold" }} />
                    <Tooltip
                      contentStyle={{ borderRadius: "12px", border: "none", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)", fontWeight: "bold", color: "#1C2E20" }}
                      itemStyle={{ color: "#1C2E20" }}
                      formatter={(value) => [`${value}`, "Trung bình tuần"]}
                    />
                    <Line type="monotone" dataKey="weight" stroke="#1C2E20" strokeWidth={3} dot={{ r: 4, fill: "#1C2E20", strokeWidth: 2, stroke: "#FFF" }} activeDot={{ r: 6 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="py-16 text-center text-brand-moss/50 bg-brand-paper/50 rounded-2xl font-bold border border-dashed border-brand-line">
                Học viên này chưa nhập đủ dữ liệu cân nặng.
              </div>
            )}
          </div>
        )}

        {/* ===== TAB SỐ ĐO ===== */}
        {tab === "measurements" && (
          <div className="bg-white p-5 rounded-2xl border border-brand-line shadow-sm">
            <BodyMeasurementsTable
              clientId={clientId}
              initialMeasurements={profile.measurements}
              coachingDurationWeeks={durationWeeks}
              initialTargetWeek={Number.isFinite(weekParam) && weekParam > 0 ? weekParam : Math.max(1, currentWeek)}
              isCoachView={true}
              onMeasurementsUpdated={(m) => setProfile((prev: any) => ({ ...prev, measurements: m }))}
            />
          </div>
        )}

        {/* ===== TAB TRACKING ===== */}
        {tab === "tracking" && (
          <>
            {/* Cài đặt Tracking & Gamification */}
            <div className="bg-white p-5 rounded-2xl border border-brand-line shadow-sm space-y-5">
              <div className="flex items-center justify-between border-b pb-2">
                <h2 className="font-bold flex items-center gap-2 text-gray-800">
                  <Gamepad2 className="w-5 h-5 text-brand-sage" /> Cài đặt Tracking & Gamification
                </h2>
                <div className="flex items-center gap-3">
                  {savedMessage && <span className="text-brand-sage text-sm font-bold flex items-center gap-1"><CheckCircle size={16} /> {savedMessage}</span>}
                  <button
                    onClick={handleSaveSettings}
                    disabled={saving}
                    className="flex items-center gap-2 bg-brand-moss text-white px-4 py-2 rounded-xl font-bold text-sm shadow-sm hover:bg-brand-mossDeep disabled:opacity-60"
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Lưu cài đặt
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 bg-brand-paper/40 p-3 rounded-xl border border-brand-line/60">
                    <div>
                      <label className="block text-[10px] font-black text-brand-moss mb-1 uppercase tracking-wider">Ngày bắt đầu (Thứ 2)</label>
                      <input type="date" value={profile.coaching_start_date || ""} onChange={e => setProfile({ ...profile, coaching_start_date: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-brand-moss mb-1 uppercase tracking-wider">Số tuần Coaching</label>
                      <select value={durationWeeks} onChange={e => setProfile({ ...profile, coaching_duration_weeks: parseInt(e.target.value) })} className={inputCls}>
                        {[4, 8, 12, 16, 24].map(n => <option key={n} value={n}>{n} Tuần</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wider">Level Mở Khóa Khách Hàng</label>
                    <div className="flex gap-2">
                      {[1, 2, 3].map(l => (
                        <button
                          key={l}
                          onClick={() => setProfile({ ...profile, tracking_level: l })}
                          className={`flex-1 py-2 rounded-lg font-bold border transition-colors ${level === l ? "bg-brand-moss text-white border-brand-moss" : "bg-gray-50 text-gray-400 border-gray-200 hover:bg-gray-100"}`}
                        >
                          Level {l}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2 font-medium italic">
                      {level === 1 && "L1: Chỉ nhập Cân nặng (Dành cho 2 tuần đầu)."}
                      {level === 2 && "L2: Cân nặng + Bước chân (Bắt đầu tạo thói quen vận động)."}
                      {level === 3 && "L3: Full tính năng (+Calo & Protein). Dành cho khách đã hiểu về dinh dưỡng."}
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wider">Chế Độ Dinh Dưỡng</label>
                    <div className="flex bg-gray-50 p-1 rounded-lg border border-gray-200">
                      {([["cut", "🟢 Giảm mỡ", "text-green-600"], ["bulk", "🔴 Tăng cân", "text-red-500"], ["maintain", "⚪️ Duy trì (Recomp)", "text-blue-500"]] as const).map(([key, label, color]) => (
                        <button
                          key={key}
                          onClick={() => setProfile({ ...profile, goal_type: key })}
                          className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${goal === key ? `bg-white shadow-sm ${color}` : "text-gray-400"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 bg-gray-50 p-4 rounded-xl border border-gray-100 content-start">
                  {([
                    ["target_weight_num", "Đích Cân Nặng (kg/lbs)", "VD: 65", "decimal"],
                    ["target_steps", "Target Steps", "VD: 10000", "numeric"],
                    ["target_calories", "Target Calo", "VD: 2000", "numeric"],
                    ["target_protein", "Target Đạm (g)", "VD: 150", "numeric"],
                  ] as const).map(([key, label, ph, mode]) => (
                    <div key={key}>
                      <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">{label}</label>
                      <input
                        type="text"
                        inputMode={mode}
                        value={profile[key] ?? ""}
                        onChange={e => setProfile({ ...profile, [key]: e.target.value })}
                        className={inputCls}
                        placeholder={ph}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Quản trị Lộ trình: tất cả các tuần trên 1 màn hình */}
            <div className="bg-white p-5 rounded-2xl border border-brand-line shadow-sm space-y-4">
              <div className="border-b pb-2">
                <h2 className="font-bold flex items-center gap-2 text-gray-800">
                  <CalendarDays className="w-5 h-5 text-brand-sage" /> Quản trị Lộ trình ({durationWeeks} Tuần)
                </h2>
                <p className="text-xs text-gray-500 mt-1">Số trung bình mỗi ngày, chỉ tính những ngày khách có nhập. Bấm vào từng tuần để xem chi tiết.</p>
              </div>

              {!profile.coaching_start_date ? (
                <div className="bg-orange-50 border border-orange-200 p-4 rounded-xl text-orange-800 text-sm font-semibold text-center">
                  ⚠️ Vui lòng chọn "Ngày bắt đầu (Thứ 2)" ở khung phía trên và bấm Lưu cài đặt để kích hoạt bảng theo dõi!
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                  <table className="w-full text-sm text-left border-collapse min-w-[720px] table-fixed">
                    <colgroup>
                      <col style={{ width: "18%" }} />
                      <col /><col /><col /><col /><col /><col />
                    </colgroup>
                    <thead className="bg-brand-moss text-white font-bold uppercase text-[10px] tracking-wider">
                      <tr>
                        <th className="p-3">Tuần</th>
                        <th className="p-3 text-center">Cân TB</th>
                        <th className="p-3 text-center">Bước TB/ngày</th>
                        <th className="p-3 text-center">Calo TB/ngày</th>
                        <th className="p-3 text-center">Đạm TB/ngày</th>
                        <th className="p-3 text-center">Ngày nhập</th>
                        <th className="p-3 text-center">Buổi tập</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Hàng trung bình toàn khóa */}
                      <tr className="bg-brand-sand/30 border-b-2 border-brand-line">
                        <td className="p-3 font-black text-brand-mossDeep whitespace-nowrap">TB toàn khóa</td>
                        <Cell value={fmtW(overall.weight)} tone="none" />
                        <Cell value={fmtInt(overall.steps)} tone={stepTone(overall.steps, overall.tSteps)} />
                        <Cell value={fmtInt(overall.cal)} tone={calTone(overall.cal, overall.tCal, goal)} />
                        <Cell value={fmtInt(overall.pro)} tone={proTone(overall.pro, overall.tPro)} />
                        <Cell value={`${overall.loggedDays}/${overall.totalDays}`} tone={overall.totalDays ? (overall.loggedDays / overall.totalDays >= 0.85 ? "good" : overall.loggedDays / overall.totalDays >= 0.6 ? "warn" : "bad") : "none"} />
                        <Cell value={fmtWorkouts(overall.wDone, overall.wPlanned)} tone={overall.wPlanned ? (overall.wDone / overall.wPlanned >= 0.9 ? "good" : overall.wDone / overall.wPlanned >= 0.7 ? "warn" : "bad") : "none"} />
                      </tr>

                      {weeks.map((w, i) => {
                        const prev = i > 0 ? weeks[i - 1] : undefined;
                        const isOpen = expanded.has(w.week);
                        if (w.isFuture) {
                          return (
                            <tr key={w.week} className="border-b border-gray-100 text-gray-300">
                              <td className="p-3 font-bold whitespace-nowrap">Tuần {w.week} <span className="text-[10px] font-medium">{w.start.format("DD/MM")}–{w.end.format("DD/MM")}</span></td>
                              <td colSpan={6} className="p-3 text-center text-xs font-semibold">Chưa tới</td>
                            </tr>
                          );
                        }
                        const fb = isOpen ? buildFeedback(w, prev) : null;
                        return (
                          isOpen ? (
                            <tr key={w.week} id={`week-${w.week}`} className="scroll-mt-4">
                              <td colSpan={7} className="px-1.5 py-2">
                                <div className="rounded-2xl border-2 border-brand-moss overflow-hidden shadow-md">
                                  {/* Hàng tiêu đề tuần đang mở */}
                                  <div
                                    onClick={() => toggleWeek(w.week)}
                                    className={`${WEEK_GRID} items-center bg-brand-moss text-white cursor-pointer hover:bg-brand-mossDeep transition-colors`}
                                  >
                                    <div className="p-3 whitespace-nowrap">
                                      <span className="inline-flex items-center gap-1 font-bold text-white">
                                        <ChevronDown size={14} />
                                        Tuần {w.week}
                                        {w.isCurrent && <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" title="Tuần hiện tại" />}
                                        {(() => { const c = checkins[w.start.format("YYYY-MM-DD")]; return c?.checked_in ? <span title="Đã check-in" className="text-xs">🟢</span> : (c?.praise || c?.improve) ? <span title="Chờ check-in" className="text-xs">🟡</span> : null; })()}
                                      </span>
                                      <span className="block text-[10px] ml-5 text-brand-sand">{w.start.format("DD/MM")}–{w.end.format("DD/MM")}</span>
                                    </div>
                                    <div className="p-1 text-center"><CellBox onDark value={fmtW(w.weight)} tone="none"><Delta onDark cur={w.weight} prev={prev?.weight ?? null} decimals={1} goodWhenUp={weightGoodWhenUp} /></CellBox></div>
                                    <div className="p-1 text-center"><CellBox onDark value={fmtInt(w.steps)} tone={stepTone(w.steps, w.tSteps)}><Delta cur={w.steps} prev={prev?.steps ?? null} goodWhenUp={true} /></CellBox></div>
                                    <div className="p-1 text-center"><CellBox onDark value={fmtInt(w.cal)} tone={calTone(w.cal, w.tCal, goal)} /></div>
                                    <div className="p-1 text-center"><CellBox onDark value={fmtInt(w.pro)} tone={proTone(w.pro, w.tPro)}><Delta cur={w.pro} prev={prev?.pro ?? null} goodWhenUp={true} /></CellBox></div>
                                    <div className="p-1 text-center"><CellBox onDark value={`${w.loggedDays}/${w.elapsedDays}`} tone={daysTone(w.loggedDays, w.elapsedDays)} /></div>
                                    <div className="p-1 text-center"><CellBox onDark value={fmtWorkouts(w.wDone, w.wPlanned)} tone={workoutTone(w.wDone, w.wPlanned, w.isCurrent)} /></div>
                                  </div>

                                  {/* Hàng Mục tiêu ngay dưới số trung bình, thẳng cột, mỗi số đóng khung để nổi bật */}
                                  <div className={`${WEEK_GRID} items-center bg-brand-sand/35 border-b-2 border-brand-sand`}>
                                    <div className="px-3 py-2 text-xs font-black uppercase tracking-wider text-brand-mossDeep whitespace-nowrap">🎯 Mục tiêu</div>
                                    {[
                                      num(profile.target_weight_num) ? fmtW(num(profile.target_weight_num)) : "–",
                                      fmtInt(w.tSteps),
                                      fmtInt(w.tCal),
                                      fmtInt(w.tPro),
                                      `${w.elapsedDays}/${w.elapsedDays}`,
                                      w.wPlanned ? `${w.wPlanned} buổi` : "–",
                                    ].map((v, k) => (
                                      <div key={k} className="p-1 text-center">
                                        <div className="py-1.5 px-1 rounded-md bg-white border-2 border-brand-moss/70 text-brand-mossDeep font-black whitespace-nowrap shadow-sm">{v}</div>
                                      </div>
                                    ))}
                                  </div>

                                  {/* Chi tiết 7 ngày + nhận xét */}
                                  <div className="bg-white">
                                    {/* Cùng tỉ lệ cột với hàng tiêu đề ở trên để các số thẳng hàng */}
                                    <table className="w-full text-sm border-collapse table-fixed">
                                      <colgroup>
                                        <col style={{ width: "18%" }} />
                                        <col /><col /><col /><col /><col /><col />
                                      </colgroup>
                                      <thead className="bg-brand-sage/25 text-[10px] font-bold uppercase tracking-wider text-brand-moss/70">
                                        <tr>
                                          <th className="px-3 py-2 text-left">Ngày</th>
                                          <th className="p-2 text-center">Cân (kg/lbs)</th>
                                          <th className="p-2 text-center">Bước chân</th>
                                          <th className="p-2 text-center">Calo in</th>
                                          <th className="p-2 text-center">Protein (g)</th>
                                          <th className="p-2 text-center">Đã nhập</th>
                                          <th className="p-2 text-center">Buổi tập</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {w.days.map(({ date, dateStr, row }) => {
                                          const isToday = date.isSame(dayjs(), "day");
                                          const tS = num(row?.target_steps) ?? num(profile.target_steps);
                                          const tC = num(row?.target_calories) ?? num(profile.target_calories);
                                          const tP = num(row?.target_protein) ?? num(profile.target_protein);
                                          const logged = !!row && !!(num(row.weight) || num(row.steps) || num(row.calories) || num(row.protein));
                                          const missed = !logged && date.isBefore(dayjs(), "day");
                                          const dayWorkouts = workoutsPerDay[dateStr] || [];
                                          const multi = dayWorkouts.length > 1;
                                          return (
                                            <Fragment key={dateStr}>
                                            <tr className={`border-t border-gray-100 ${isToday ? "bg-brand-moss/5" : ""}`}>
                                              <td className="px-3 py-2 whitespace-nowrap">
                                                <span className="font-bold text-gray-700">{WEEKDAY_VI[date.day()]}</span>
                                                <span className="text-xs text-gray-400 ml-1">{date.format("DD/MM")}</span>
                                              </td>
                                              <td className="p-2 text-center font-medium text-gray-700">{row?.weight || "-"}</td>
                                              <Cell value={num(row?.steps) ? fmtInt(num(row.steps)) : "-"} tone={stepTone(num(row?.steps), tS)} />
                                              <Cell value={num(row?.calories) ? fmtInt(num(row.calories)) : "-"} tone={calTone(num(row?.calories), tC, row?.goal_type || goal)} />
                                              <Cell value={num(row?.protein) ? fmtInt(num(row.protein)) : "-"} tone={proTone(num(row?.protein), tP)} />
                                              <td className={`p-2 text-center font-black ${logged ? "text-emerald-600" : missed ? "text-red-500" : "text-gray-300"}`}>
                                                {logged ? "✓" : missed ? "✗" : "–"}
                                              </td>
                                              <td className="p-2 text-center font-bold text-brand-moss">
                                                {dayWorkouts.length ? <span className={multi ? "text-amber-600" : ""}>🏋️{multi ? ` ×${dayWorkouts.length}` : ""}</span> : <span className="text-gray-300">–</span>}
                                              </td>
                                            </tr>
                                            {/* Chi tiết buổi tập trong ngày: buổi nào, Block/Tuần nào trong Giáo án, xong lúc mấy giờ */}
                                            {dayWorkouts.length > 0 && (
                                              <tr className={isToday ? "bg-brand-moss/5" : ""}>
                                                <td colSpan={7} className="px-3 pb-2 pt-0">
                                                  <div className={`rounded-lg border px-3 py-2 text-xs ${multi ? "bg-amber-50 border-amber-200" : "bg-brand-paper border-brand-line"}`}>
                                                    {multi && <p className="font-black text-amber-700 mb-1">⚠️ {dayWorkouts.length} buổi được đánh dấu hoàn thành trong cùng 1 ngày</p>}
                                                    <ul className="space-y-0.5">
                                                      {dayWorkouts.map((wk, k) => (
                                                        <li key={k} className="flex flex-wrap items-center gap-x-1.5 text-brand-mossDeep">
                                                          <span className="font-bold">🏋️ {wk.name}</span>
                                                          <span className="text-brand-moss/50">·</span>
                                                          <span>Tuần {wk.weekNumber} của {wk.blockName}{wk.programName ? ` (${wk.programName})` : ""}</span>
                                                          {wk.completedAt && (
                                                            <>
                                                              <span className="text-brand-moss/50">·</span>
                                                              <span className="text-brand-moss/70">xong lúc {dayjs(wk.completedAt).format("HH:mm")}</span>
                                                            </>
                                                          )}
                                                        </li>
                                                      ))}
                                                    </ul>
                                                  </div>
                                                </td>
                                              </tr>
                                            )}
                                            </Fragment>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>

                                  <div className="p-3 bg-brand-sage/25">

                                  {fb && (fb.good.length > 0 || fb.improve.length > 0) && (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 mb-1">✅ Làm tốt</p>
                                        {fb.good.length ? (
                                          <ul className="text-sm text-emerald-900 font-semibold space-y-0.5">{fb.good.map(t => <li key={t}>• {t}</li>)}</ul>
                                        ) : <p className="text-sm text-emerald-900/50">Chưa có điểm nổi bật</p>}
                                      </div>
                                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                                        <p className="text-[10px] font-black uppercase tracking-wider text-amber-700 mb-1">⚠️ Cần cải thiện tuần sau</p>
                                        {fb.improve.length ? (
                                          <ul className="text-sm text-amber-900 font-semibold space-y-0.5">{fb.improve.map(t => <li key={t}>• {t}</li>)}</ul>
                                        ) : <p className="text-sm text-amber-900/50">Không có, giữ phong độ!</p>}
                                      </div>
                                    </div>
                                  )}

                                  {w.elapsedDays > 0 && (
                                    <CheckinPanel
                                      key={w.week}
                                      clientId={clientId}
                                      clientName={clientName}
                                      weekNumber={w.week}
                                      weekStart={w.start.format("YYYY-MM-DD")}
                                      row={checkins[w.start.format("YYYY-MM-DD")]}
                                      suggestion={fb || { good: [], improve: [] }}
                                      tableMissing={checkinTableMissing}
                                      onSaved={(r) => setCheckins(prev => ({ ...prev, [r.week_start]: r }))}
                                    />
                                  )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            <tr
                              key={w.week}
                              onClick={() => toggleWeek(w.week)}
                              className={`cursor-pointer transition-colors border-b border-gray-100 hover:bg-brand-paper ${w.isCurrent ? "bg-brand-moss/5" : ""}`}
                            >
                              <td className="p-3 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 font-bold text-brand-moss">
                                  <ChevronRight size={14} />
                                  Tuần {w.week}
                                  {w.isCurrent && <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" title="Tuần hiện tại" />}
                                        {(() => { const c = checkins[w.start.format("YYYY-MM-DD")]; return c?.checked_in ? <span title="Đã check-in" className="text-xs">🟢</span> : (c?.praise || c?.improve) ? <span title="Chờ check-in" className="text-xs">🟡</span> : null; })()}
                                </span>
                                <span className="block text-[10px] ml-5 text-gray-400">{w.start.format("DD/MM")}–{w.end.format("DD/MM")}</span>
                              </td>
                              <Cell value={fmtW(w.weight)} tone="none"><Delta cur={w.weight} prev={prev?.weight ?? null} decimals={1} goodWhenUp={weightGoodWhenUp} /></Cell>
                              <Cell value={fmtInt(w.steps)} tone={stepTone(w.steps, w.tSteps)}><Delta cur={w.steps} prev={prev?.steps ?? null} goodWhenUp={true} /></Cell>
                              <Cell value={fmtInt(w.cal)} tone={calTone(w.cal, w.tCal, goal)} />
                              <Cell value={fmtInt(w.pro)} tone={proTone(w.pro, w.tPro)}><Delta cur={w.pro} prev={prev?.pro ?? null} goodWhenUp={true} /></Cell>
                              <Cell value={`${w.loggedDays}/${w.elapsedDays}`} tone={daysTone(w.loggedDays, w.elapsedDays)} />
                              <Cell value={fmtWorkouts(w.wDone, w.wPlanned)} tone={workoutTone(w.wDone, w.wPlanned, w.isCurrent)} />
                            </tr>
                          )
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function ClientMetricsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-brand-paper flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-brand-sage" /></div>}>
      <MetricsInner />
    </Suspense>
  );
}
