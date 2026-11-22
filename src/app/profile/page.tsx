"use client";
import ClientNav from '@/components/ClientNav';
import { useState, useEffect } from "react";
import useSWR from 'swr';
import dayjs from 'dayjs';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { supabase } from "@/lib/supabase";
import { Loader2, UserCircle, Activity, LogOut, Lock, Globe } from "lucide-react";
import BodyMeasurementsTable from "@/components/BodyMeasurementsTable";
import { useLanguage } from "@/lib/LanguageContext";

export default function ProfilePage() {
  const { language, setLanguage, t } = useLanguage();
  const fetcher = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      window.location.href = "/login";
      return null;
    }
    const userId = session.user.id;
    const [userRes, profileRes, metricsRes] = await Promise.all([
      supabase.from('users').select('*').eq('id', userId).single(),
      supabase.from('client_profiles').select('*').eq('id', userId).single(),
      supabase.from('daily_metrics').select('date, weight').eq('client_id', userId).gt('weight', 0).order('date', { ascending: true })
    ]);
    
    const profile = profileRes.data;
    const metrics = metricsRes.data || [];
    
    let chartData: any[] = [];
    let minWeight = Infinity;
    let maxWeight = -Infinity;
    
    if (metrics && metrics.length > 0) {
      let start = profile?.coaching_start_date ? dayjs(profile.coaching_start_date).startOf('day') : dayjs(metrics[0].date).startOf('day');
      if (dayjs(metrics[0].date).startOf('day').isBefore(start)) {
        start = dayjs(metrics[0].date).startOf('day');
      }

      const weeksMap: Record<number, number[]> = {};
      
      metrics.forEach(m => {
        const mDate = dayjs(m.date).startOf('day');
        const wIndex = Math.floor(mDate.diff(start, 'day') / 7) + 1;
        if (!weeksMap[wIndex]) weeksMap[wIndex] = [];
        weeksMap[wIndex].push(m.weight);
        
        if (m.weight < minWeight) minWeight = m.weight;
        if (m.weight > maxWeight) maxWeight = m.weight;
      });
      
      chartData = Object.keys(weeksMap).sort((a,b) => parseInt(a) - parseInt(b)).map(weekNum => {
        const arr = weeksMap[parseInt(weekNum)];
        const avg = arr.reduce((a: number, b: number) => a+b, 0) / arr.length;
        return {
          name: `Tuần ${weekNum}`,
          weight: parseFloat(avg.toFixed(1))
        };
      });
    }
    
    return { 
      sessionUser: session.user,
      user: userRes.data, 
      profile, 
      chartData,
      yDomain: minWeight !== Infinity ? [Math.max(0, Math.floor(minWeight - 3)), Math.ceil(maxWeight + 3)] : ['auto', 'auto']
    };
  };

  const { data, isLoading: loading, mutate } = useSWR('profile_page', fetcher, { revalidateOnFocus: true });
  const user = data?.user;
  const sessionUser = data?.sessionUser;
  const profile = data?.profile;
  const clientFullName = user?.full_name 
    || sessionUser?.user_metadata?.full_name 
    || sessionUser?.user_metadata?.name 
    || user?.email?.split('@')[0] 
    || (language === 'vi' ? 'Học viên' : 'Client');
  const rawChartData = data?.chartData || [];
  const chartData = rawChartData.map((item: any) => ({
    ...item,
    name: item.name.replace(/^Tuần\s+/, `${t('week')} `)
  }));
  const yDomain: any[] = data?.yDomain || ['auto', 'auto'];

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = "/login";
  };

  if (loading) {
    return (
      <div className="max-w-md mx-auto min-h-screen bg-brand-paper shadow-2xl relative pb-24 font-nunito animate-pulse">
        {/* Header Skeleton */}
        <div className="bg-brand-mossDeep px-5 pb-6 pt-[max(env(safe-area-inset-top),20px)] rounded-b-[2rem] shadow-lg relative">
          <div className="flex justify-between items-start mb-6 relative z-10">
            <div className="bg-white/20 px-3 py-1.5 rounded-lg w-28 h-7"></div>
          </div>
          <div className="flex items-center gap-4 relative z-10">
            <div className="w-[52px] h-[52px] bg-white/20 rounded-full border-[3px] border-white/10 shrink-0"></div>
            <div className="space-y-2">
              <div className="w-32 h-8 bg-white/20 rounded-lg"></div>
              <div className="w-24 h-3 bg-white/20 rounded-full"></div>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-6">
          {/* Card 1 Skeleton */}
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
            <div className="w-32 h-6 bg-brand-line/50 rounded mb-4"></div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="w-16 h-3 bg-brand-line/40 rounded"></div>
                <div className="w-20 h-6 bg-brand-line/60 rounded"></div>
              </div>
              <div className="space-y-2">
                <div className="w-16 h-3 bg-brand-line/40 rounded"></div>
                <div className="w-20 h-6 bg-brand-line/60 rounded"></div>
              </div>
            </div>
            <div className="bg-brand-line/20 h-24 rounded-xl mt-4 w-full"></div>
          </div>

          {/* Card 2 Skeleton */}
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
            <div className="w-24 h-6 bg-brand-line/50 rounded mb-4"></div>
            <div className="flex justify-between">
              <div className="w-12 h-4 bg-brand-line/40 rounded"></div>
              <div className="w-32 h-4 bg-brand-line/50 rounded"></div>
            </div>
            <div className="w-full h-12 bg-red-100/50 rounded-xl mt-4"></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto min-h-screen bg-brand-paper shadow-2xl relative pb-24 font-nunito">
                        {/* Header */}
      <div className="bg-brand-mossDeep px-5 pb-6 pt-[max(env(safe-area-inset-top),20px)] rounded-b-[2rem] shadow-lg relative overflow-hidden">
        <div className="flex justify-between items-center mb-5 relative z-10">
          <div className="inline-flex items-center px-3 py-1.5 border border-brand-sand/40 rounded-lg bg-white/5">
            <span className="text-brand-sand text-[10px] font-black uppercase tracking-[0.2em]">OwnYourBody</span>
          </div>
        </div>
        
        <div className="flex items-center gap-4 relative z-10">
          <div className="w-[52px] h-[52px] bg-brand-paper rounded-full border-[3px] border-brand-paper/20 flex items-center justify-center shadow-md shrink-0">
            <span className="text-brand-mossDeep text-2xl font-black">
              {clientFullName ? clientFullName.charAt(0).toUpperCase() : 'B'}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-brand-sand text-xs font-bold uppercase tracking-wider">
              {t('hello')},
            </p>
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight truncate">
              {clientFullName}
            </h1>
            <p className="text-brand-sand/80 text-[10px] font-black uppercase tracking-widest mt-0.5">
              {t('profile_title')}
            </p>
          </div>
        </div>
      </div>

      <div className="p-5 space-y-6">
        {/* Language Selection Card */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <h2 className="font-bold flex items-center gap-2 text-gray-800">
              <Globe className="w-5 h-5 text-brand-sage" /> {t('language')}
            </h2>
            <span className="text-xs text-brand-moss/60 uppercase font-bold">
              {language === 'vi' ? '🇻🇳 Tiếng Việt' : '🇬🇧 English'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={() => setLanguage('vi')}
              className={`py-2.5 px-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                language === 'vi'
                  ? 'border-brand-moss bg-brand-moss/10 text-brand-moss ring-1 ring-brand-moss shadow-sm'
                  : 'border-brand-line bg-brand-paper text-brand-moss/60 hover:border-brand-moss/40'
              }`}
            >
              <span>🇻🇳</span> {t('language_vn')}
            </button>
            <button
              onClick={() => setLanguage('en')}
              className={`py-2.5 px-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                language === 'en'
                  ? 'border-brand-moss bg-brand-moss/10 text-brand-moss ring-1 ring-brand-moss shadow-sm'
                  : 'border-brand-line bg-brand-paper text-brand-moss/60 hover:border-brand-moss/40'
              }`}
            >
              <span>🇬🇧</span> {t('language_en')}
            </button>
          </div>
        </div>

        {/* Hồ sơ thể chất */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
          <h2 className="font-bold flex items-center gap-2 text-gray-800 border-b pb-2">
            <UserCircle className="w-5 h-5 text-brand-sage" /> {t('personal_info')}
          </h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">{language === 'vi' ? 'Hiện tại' : 'Current'}</p>
              <p className="text-lg font-black text-brand-moss">{profile?.current_weight || '--'}</p>
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">{t('target')}</p>
              <p className="text-lg font-black text-brand-moss">{profile?.target_weight || '--'}</p>
            </div>
          </div>
          
          {(profile?.injury_history || profile?.notes) && (
            <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl space-y-2">
              <h3 className="text-sm font-bold text-amber-800 flex items-center gap-2"><Activity size={16}/> {language === 'vi' ? 'Lưu ý từ Coach' : "Coach's Notes"}</h3>
              {profile?.injury_history && <p className="text-xs text-amber-700 font-medium"><strong>{language === 'vi' ? 'Chấn thương:' : 'Injuries:'}</strong> {profile.injury_history}</p>}
              {profile?.notes && <p className="text-xs text-amber-700 font-medium"><strong>{language === 'vi' ? 'Ghi chú:' : 'Notes:'}</strong> {profile.notes}</p>}
            </div>
          )}

          {profile?.action_plan && (
            <div className="bg-orange-100 border-[2px] border-orange-300 shadow-[0_0_15px_rgba(253,186,116,0.5)] p-4 rounded-xl space-y-2">
              <h3 className="text-sm font-bold text-orange-950 flex items-center gap-2">🎯 {language === 'vi' ? 'Phương án xử lý' : 'Action Plan'}</h3>
              <p className="text-xs text-orange-950/90 font-medium whitespace-pre-line">{profile.action_plan}</p>
            </div>
          )}
        </div>

        {/* Biểu đồ cân nặng trung bình tuần */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center gap-2 mb-4">
            <Activity className="text-brand-moss" size={20} />
            <h3 className="font-bold text-brand-moss text-lg">{t('avg_weight')}</h3>
          </div>
          {chartData.length > 0 ? (
            <div className="h-[250px] w-full -ml-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6B7280' }} dy={10} />
                  <YAxis domain={yDomain} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6B7280' }} />
                  <Tooltip 
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)', fontWeight: 'bold', color: '#1C2E20' }}
                    itemStyle={{ color: '#1C2E20' }}
                    formatter={(value: any) => [`${value}`, language === 'vi' ? 'Trung bình' : 'Average']}
                  />
                  <Line 
                    type="monotone" 
                    dataKey="weight" 
                    stroke="#1C2E20" 
                    strokeWidth={3} 
                    dot={{ r: 4, fill: '#1C2E20', strokeWidth: 2, stroke: '#FFF' }}
                    activeDot={{ r: 6, fill: '#1C2E20', strokeWidth: 2, stroke: '#FFF' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="p-8 text-center text-brand-moss/50 bg-brand-paper/50 rounded-xl font-semibold border border-dashed border-gray-200">
              {language === 'vi' ? 'Chưa có đủ dữ liệu cân nặng để vẽ biểu đồ.' : 'Not enough weight data to display chart.'}
            </div>
          )}
        </div>

        {/* Tiến độ số đo các vòng */}
        {user?.id && (
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
            <BodyMeasurementsTable
              clientId={user.id}
              initialMeasurements={profile?.measurements}
              coachingDurationWeeks={profile?.coaching_duration_weeks || 12}
              onMeasurementsUpdated={() => mutate()}
            />
          </div>
        )}

        {/* Tài khoản */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
          <h2 className="font-bold flex items-center gap-2 text-gray-800 border-b pb-2">
            <Lock className="w-5 h-5 text-brand-sage" /> {language === 'vi' ? 'Tài khoản' : 'Account'}
          </h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between py-2">
              <span className="text-gray-500 font-bold">Email</span>
              <span className="text-gray-800 font-medium">{user?.email || '--'}</span>
            </div>
          </div>
          <button onClick={handleLogout} className="w-full py-3 bg-red-50 text-red-600 font-bold rounded-xl flex items-center justify-center gap-2 mt-4 hover:bg-red-100 transition-colors">
            <LogOut size={18} /> {t('logout')}
          </button>
        </div>
      </div>
      <ClientNav />
    </div>
  );
}
