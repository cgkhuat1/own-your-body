"use client";

import ClientNav from '@/components/ClientNav';
import { useState, useEffect } from "react";
import useSWR from 'swr';
import { CheckCircle2, Circle, Flame, CalendarDays, LogOut, UserCircle, Lock } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dayjs from "dayjs";
import { useLanguage } from '@/lib/LanguageContext';

export default function ClientDashboard({ initialData }: { initialData?: any }) {
  const router = useRouter();
  const { language, t } = useLanguage();
  const [activeWeek, setActiveWeek] = useState(1);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);

  const fetcher = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      window.location.href = "/login";
      return null;
    }

    const [userRes, profileRes] = await Promise.all([
      supabase.from('users').select('full_name, role, is_active').eq('id', session.user.id).single(),
      supabase.from('client_profiles').select('coaching_start_date, coaching_duration_weeks').eq('id', session.user.id).single()
    ]);
    const user = userRes.data;
    const profile = profileRes.data;

    if (user?.role === 'coach' || user?.role === 'founder') {
      window.location.href = "/coach";
      return null;
    }

    if (user?.is_active === false) {
      return { user, profile: null, programInfo: null };
    }

    const { data: programsData } = await supabase
      .from('programs')
      .select(`
        id, name,
        blocks (
          id, name, order_index,
          workouts (
            id, name, week_number, is_completed, is_perfect, order_index, completed_at
          )
        )
      `)
      .eq('client_id', session.user.id)
      .neq('name', `dummy-${Date.now()}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    if (programsData) {
      // Sort blocks & workouts inside
      programsData.blocks.sort((a: any, b: any) => a.order_index - b.order_index);
      programsData.blocks.forEach((b: any) => {
        b.workouts.sort((w1: any, w2: any) => {
          if (w1.week_number !== w2.week_number) {
            return (w1.week_number || 0) - (w2.week_number || 0);
          }
          return (w1.order_index || 0) - (w2.order_index || 0);
        });
      });
    }

    return { sessionUser: session.user, user, profile, programInfo: programsData };
  };

  const { data, isLoading: loading } = useSWR('program_dashboard', fetcher, { 
    fallbackData: initialData,
    revalidateOnFocus: true 
  });
  
  const user = data?.user || initialData?.user;
  const sessionUser = data?.sessionUser;
  const profile = data?.profile || initialData?.profile;
  const programInfo = data?.programInfo || initialData?.programInfo;
  
  const clientFullName = user?.full_name 
    || sessionUser?.user_metadata?.full_name 
    || sessionUser?.user_metadata?.name 
    || user?.email?.split('@')[0] 
    || (language === 'vi' ? 'Học viên' : 'Client');
  const isActive = user ? user.is_active !== false : true;

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = "/login";
  };

  // Tự động set activeBlockId và activeWeek dựa trên "Tuần hoạt động gần nhất" (Last Active Week)
  useEffect(() => {
    if (programInfo?.blocks && programInfo.blocks.length > 0 && !activeBlockId) {
      let targetBlockIndex = 0;
      let targetWeek = 1;

      let latestTime = 0;
      let latestBlockIndex = 0;
      let latestWeek = 1;
      let hasAnyCompleted = false;

      // 1. Tìm buổi tập hoàn thành GẦN ĐÂY NHẤT (dựa vào completed_at)
      programInfo.blocks.forEach((block: any, bIndex: number) => {
        block.workouts?.forEach((w: any) => {
          if (w.is_completed && w.completed_at) {
            hasAnyCompleted = true;
            const t = new Date(w.completed_at).getTime();
            if (t > latestTime) {
              latestTime = t;
              latestBlockIndex = bIndex;
              latestWeek = w.week_number;
            }
          }
        });
      });

      if (!hasAnyCompleted) {
        // Chưa tập buổi nào bao giờ -> Bắt đầu từ Block đầu tiên, Tuần đầu tiên
        targetBlockIndex = 0;
        const wks = programInfo.blocks[0].workouts?.map((w: any) => w.week_number) || [1];
        targetWeek = Math.min(...wks as number[]);
      } else {
        // 2. Kiểm tra xem tuần chứa buổi tập gần nhất đó đã XONG TOÀN BỘ chưa?
        const block = programInfo.blocks[latestBlockIndex];
        const workoutsInThatWeek = block.workouts?.filter((w: any) => w.week_number === latestWeek) || [];
        const isFullyCompleted = workoutsInThatWeek.length > 0 && workoutsInThatWeek.every((w: any) => w.is_completed);

        if (isFullyCompleted) {
          // Xong trọn vẹn tuần đó rồi -> Tính toán nhảy sang tuần kế tiếp
          const allWeeksInBlock = [...new Set(block.workouts?.map((w: any) => w.week_number) as number[])].sort((a, b) => a - b);
          const currentIndex = allWeeksInBlock.indexOf(latestWeek);
          
          if (currentIndex !== -1 && currentIndex < allWeeksInBlock.length - 1) {
            // Vẫn còn tuần tiếp theo trong CÙNG Block này -> Sang tuần kế
            targetBlockIndex = latestBlockIndex;
            targetWeek = allWeeksInBlock[currentIndex + 1];
          } else {
            // Hết tuần trong Block này rồi -> Chuyển sang Block TIẾP THEO (nếu có)
            if (latestBlockIndex < programInfo.blocks.length - 1) {
              targetBlockIndex = latestBlockIndex + 1;
              const nextBlockWks = programInfo.blocks[targetBlockIndex].workouts?.map((w: any) => w.week_number) || [1];
              targetWeek = Math.min(...nextBlockWks as number[]);
            } else {
              // Hết sạch giáo án (Tốt nghiệp) -> Đứng yên ở tuần cuối của Block cuối cùng
              targetBlockIndex = latestBlockIndex;
              targetWeek = latestWeek;
            }
          }
        } else {
          // Tuần đó vẫn còn buổi tập dở dang -> Giữ nguyên
          targetBlockIndex = latestBlockIndex;
          targetWeek = latestWeek;
        }
      }

      setActiveBlockId(programInfo.blocks[targetBlockIndex].id);
      setActiveWeek(targetWeek);
    }
  }, [programInfo, activeBlockId]);

  const activeBlock = programInfo?.blocks?.find((b: any) => b.id === activeBlockId) || programInfo?.blocks?.[0];
  const activeWorkouts = activeBlock?.workouts?.filter((w: any) => w.week_number === activeWeek) || [];

  if (loading) {
    return (
      <div className="max-w-md mx-auto min-h-screen bg-brand-paper shadow-2xl relative pb-24 font-nunito animate-pulse">
        {/* Header Skeleton */}
        <div className="bg-brand-mossDeep px-5 pb-6 pt-[max(env(safe-area-inset-top),20px)] rounded-b-[2rem] shadow-lg relative">
          <div className="flex justify-between items-start mb-6">
            <div className="bg-white/20 px-3 py-1 rounded-full w-24 h-6"></div>
            <div className="w-12 h-12 bg-white/20 rounded-full border-2 border-white/30"></div>
          </div>
          <div className="w-32 h-8 bg-white/20 rounded-lg mb-2"></div>
          <div className="w-48 h-4 bg-white/20 rounded-full"></div>
        </div>

        <div className="px-5 mt-6 space-y-6">
          {/* Tabs Skeleton */}
          <div className="flex gap-2 mb-6">
            <div className="flex-1 h-12 bg-brand-line/30 rounded-2xl"></div>
            <div className="flex-1 h-12 bg-brand-line/50 rounded-2xl"></div>
          </div>

          {/* Block Skeleton */}
          <div className="mb-4">
            <div className="w-40 h-6 bg-brand-line/50 rounded mb-3"></div>
            <div className="space-y-3">
              {[1, 2].map(i => (
                <div key={i} className="bg-white border border-brand-line rounded-2xl p-5 flex items-center justify-between">
                  <div className="space-y-2">
                    <div className="w-16 h-4 bg-brand-line/50 rounded"></div>
                    <div className="w-32 h-5 bg-brand-line/40 rounded"></div>
                  </div>
                  <div className="w-8 h-8 rounded-full bg-brand-line/30"></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Grace Period Logic
  let durationWeeks = 12;
  let gracePeriodWeeks = 3;
  let maxAllowedWeeks = 15;
  let isExpired = false;

  if (profile?.coaching_start_date) {
    durationWeeks = profile.coaching_duration_weeks || 12;
    gracePeriodWeeks = Math.ceil(durationWeeks * 0.25);
    maxAllowedWeeks = durationWeeks + gracePeriodWeeks;
    
    const start = dayjs(profile.coaching_start_date).startOf('day');
    const diff = dayjs().startOf('day').diff(start, 'day');
    const clientRealWeek = Math.max(1, Math.floor(diff / 7) + 1);

    if (clientRealWeek > maxAllowedWeeks) {
      isExpired = true;
    }
  }

  // Màn hình vô hiệu hóa
  if (!isActive || isExpired) {
    return (
      <div className="min-h-screen bg-brand-paper flex items-center justify-center p-6 text-center">
        <div className="max-w-md bg-white p-8 rounded-3xl shadow-xl border border-brand-line w-full">
          <div className="w-20 h-20 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6">
            <Lock size={40} />
          </div>
          <h1 className="text-2xl font-black text-brand-moss mb-3">
            {isExpired ? "Hành trình khép lại" : "Tài khoản bị khóa"}
          </h1>
          <p className="text-brand-moss/70 leading-relaxed mb-8">
            {isExpired 
              ? `Gói Coaching ${durationWeeks} tuần (kèm ${gracePeriodWeeks} tuần hỗ trợ thêm) của bạn đã kết thúc. Chúc mừng bạn đã nỗ lực hết mình! Vui lòng liên hệ Coach để đánh giá lại hành trình hoặc gia hạn.`
              : "Gói Coaching của bạn đang bị tạm ngưng. Lịch tập đã được đưa vào Kho lưu trữ. Vui lòng liên hệ Coach để biết thêm chi tiết."}
          </p>
          <button onClick={handleLogout} className="w-full py-4 rounded-xl font-bold text-white bg-brand-moss hover:bg-brand-mossDeep transition-colors shadow-md">
            Đăng xuất
          </button>
        </div>
      </div>
    );
  }

  let programData = null;
  let completedThisWeek = 0;
  let compliance = 0;

  if (programInfo && activeBlockId) {
    const activeBlock = programInfo.blocks.find((b: any) => b.id === activeBlockId);
    if (activeBlock) {
      


  const formatWeeks = (block: any) => {
    const weeksMap = new Map();
    if (block?.workouts && Array.isArray(block.workouts)) {
      block.workouts.forEach((wo: any) => {
        const wn = wo.week_number || 1;
        if (!weeksMap.has(wn)) {
          weeksMap.set(wn, { id: wn, name: `${t('week')} ${wn}`, workouts: [] });
        }
        weeksMap.get(wn).workouts.push({
          id: wo.id,
          name: wo.name,
          order_index: wo.order_index,
          status: wo.is_completed ? (wo.is_perfect ? 'perfect' : 'partial') : 'incomplete'
        });
      });
    }
    return Array.from(weeksMap.values()).sort((a, b) => a.id - b.id).map(w => {
       w.workouts.sort((a:any, b:any) => (a.order_index || 0) - (b.order_index || 0));
       return w;
    });
  };

  const weeks = formatWeeks(activeBlock);

      programData = { weeks };
      
      const currentWeek = weeks.find((w: any) => w.id === activeWeek);
      if (currentWeek) {
        const total = currentWeek.workouts.length;
        completedThisWeek = currentWeek.workouts.filter((w: any) => w.status === 'perfect').length;
        compliance = total > 0 ? Math.round((completedThisWeek / total) * 100) : 0;
      }
    }
  }

  return (
    <div className="max-w-md mx-auto min-h-screen bg-brand-paper shadow-2xl relative pb-24">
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
              {t('program_title')}
            </p>
          </div>
        </div>

        {/* Consistency Widget */}
        <div className="bg-brand-moss rounded-xl p-4 border border-brand-sand/20 relative overflow-hidden mt-6">
          <div className="absolute -right-4 -bottom-4 opacity-10">
            <Flame size={80} className="text-brand-sand" />
          </div>
          <div className="relative z-10 flex justify-between items-center">
            <div>
              <div className="flex items-center space-x-2 text-brand-sand mb-1">
                <Flame size={16} />
                <span className="font-bold text-xs uppercase tracking-wider">
                  {language === 'vi' ? 'Chuỗi tập luyện' : 'Consistency'}
                </span>
              </div>
              <p className="text-white text-sm">{t('compliance')}: <span className="font-bold">{compliance}%</span> <span className="text-white/60 text-xs">({language === 'vi' ? 'Tuần này' : 'This week'})</span></p>
            </div>
            <div className="w-10 h-10 bg-brand-sand rounded-full flex items-center justify-center shadow-inner">
              <span className="text-brand-mossDeep font-black text-lg">{completedThisWeek}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-5">
        {programData ? (
          <>
            <div className="mb-4">
              <h2 className="text-brand-moss font-black text-xl flex items-center space-x-2 mb-3">
                <CalendarDays size={20} className="text-brand-sand" />
                <span>Phase: {programInfo?.name}</span>
              </h2>
              
              {/* Block Tabs */}
              {programInfo?.blocks && programInfo.blocks.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                  {programInfo.blocks.map((b: any) => (
                    <button
                      key={b.id}
                      onClick={() => { setActiveBlockId(b.id); setActiveWeek(1); }}
                      className={`flex-shrink-0 px-4 py-1.5 rounded-lg font-bold text-sm transition-all border ${
                        activeBlockId === b.id 
                          ? "bg-brand-mossDeep text-white border-brand-mossDeep shadow-sm" 
                          : "bg-white text-brand-moss/60 border-brand-line hover:bg-brand-paper"
                      }`}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex space-x-2 mb-6 overflow-x-auto p-2 -mx-2 scrollbar-hide">
              {programData.weeks.map((week: any) => (
                <button
                  key={week.id}
                  onClick={() => setActiveWeek(week.id)}
                  className={`flex-shrink-0 px-4 py-2 rounded-full font-bold text-sm transition-all shadow-sm ${
                    activeWeek === week.id 
                      ? "bg-brand-moss text-white ring-2 ring-brand-sand ring-offset-2 ring-offset-brand-paper" 
                      : "bg-white text-brand-moss/60 hover:bg-brand-sand/30 border border-brand-line"
                  }`}
                >
                  {week.name}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {programData.weeks.find((w: any) => w.id === activeWeek)?.workouts?.length > 0 ? (
                programData.weeks.find((w: any) => w.id === activeWeek)?.workouts.map((workout: any) => (
                  <Link 
                    href={`/workout?id=${workout.id}`}
                    key={workout.id} 
                    className={`rounded-2xl p-5 shadow-sm border flex items-center justify-between cursor-pointer transition-all group block ${
                      workout.status === 'perfect'
                        ? "bg-gradient-to-tr from-[#B8860B] via-[#FCE3A1] to-[#D4AF37] border-[2px] border-[#B8860B] shadow-[0_8px_30px_rgba(212,175,55,0.5)] transform scale-[1.01] hover:scale-[1.03] relative overflow-hidden" 
                        : workout.status === 'partial' 
                        ? "bg-orange-100 border-[2px] border-orange-300 shadow-[0_0_15px_rgba(253,186,116,0.5)] hover:shadow-[0_0_20px_rgba(253,186,116,0.8)]"
                        : "bg-white border-brand-line hover:border-brand-sand hover:shadow-md"
                    }`}
                  >
                    <div>
                      <h3 className={`font-bold text-lg transition-colors ${
                        workout.status === 'perfect' ? 'text-brand-mossDeep drop-shadow-sm' : workout.status === 'partial' ? 'text-orange-950' : 'text-brand-moss group-hover:text-brand-mossDeep'
                      }`}>
                        {workout.name}
                      </h3>
                    </div>
                    
                    {/* Checkmark bên phải */}
                    <div className="flex-shrink-0 ml-4 relative">
                      {workout.status === 'perfect' ? (
                        <>
                          <div className="absolute inset-0 bg-[#FCE3A1]/70 blur-md rounded-full animate-pulse"></div>
                          <CheckCircle2 className="text-brand-mossDeep relative z-10" fill="#FCE3A1" size={32} />
                        </>
                      ) : workout.status === 'partial' ? (
                        <CheckCircle2 className="text-white drop-shadow-sm" fill="#FDBA74" size={32} />
                      ) : (
                        <Circle className="text-brand-line/60" size={32} />
                      )}
                    </div>
                  </Link>
                ))
              ) : (
                <div className="bg-white rounded-xl p-8 shadow-sm border border-brand-line border-dashed flex flex-col items-center justify-center text-center">
                  <div className="w-12 h-12 bg-brand-paper rounded-full flex items-center justify-center mb-3">
                    <CalendarDays className="text-brand-moss/30" size={24} />
                  </div>
                  <h3 className="font-bold text-brand-moss mb-1">{t('no_program')}</h3>
                  <p className="text-sm text-brand-moss/50">
                    {language === 'vi' ? 'Tuần này của bạn trống. Chờ HLV lên lịch nhé!' : 'This week is empty. Waiting for coach to schedule workouts!'}
                  </p>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="text-center py-10">
            <h3 className="font-bold text-brand-moss mb-1">{t('no_program')}</h3>
            <p className="text-sm text-brand-moss/50">{t('contact_coach')}</p>
          </div>
        )}
      </div>
      <ClientNav />
    </div>
  );
}