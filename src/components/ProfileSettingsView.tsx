import React, { useState } from 'react';
import {
  Bell,
  Building2,
  CalendarArrowDown,
  Check,
  ChevronRight,
  Clock,
  CloudCog,
  Download,
  Edit3,
  Globe,
  History,
  LogOut,
  Palette,
  RefreshCw,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AppSettings,
  AuthSession,
  CampusId,
  Course,
  PeriodTime,
  StudentProfile,
  SyncLogEntry,
  ThemeId,
} from '../types';
import { THEMES, ThemeConfig } from '../data/njustData';
import { exportCoursesToIcs, parseNjustQiangzhiHtml, diffCourses } from '../utils/scheduleEngine';
import { isNativeAndroid, NjustSyncPlugin } from '../utils/nativeBridge';

interface ProfileSettingsViewProps {
  theme: ThemeConfig;
  profile: StudentProfile;
  settings: AppSettings;
  authSession: AuthSession;
  courses: Course[];
  periods: PeriodTime[];
  currentWeek: number;
  isSyncing: boolean;
  lastSyncTime: string;
  syncLogs: SyncLogEntry[];
  onUpdateProfile: (partial: Partial<StudentProfile>) => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onSwitchCampusTimetable: (campus: CampusId) => void;
  onQuickSync: () => void;
  onApplySyncedCourses: (
    nextCourses: Course[],
    source: SyncLogEntry['source'],
    summary: string,
    details: string[],
    hasChanges: boolean
  ) => void;
  onResetDemo: () => void;
  onLogout: () => void;
}

export const ProfileSettingsView: React.FC<ProfileSettingsViewProps> = ({
  theme,
  profile,
  settings,
  authSession,
  courses,
  periods,
  currentWeek,
  isSyncing,
  lastSyncTime,
  syncLogs,
  onUpdateProfile,
  onUpdateSettings,
  onSwitchCampusTimetable,
  onQuickSync,
  onApplySyncedCourses,
  onResetDemo,
  onLogout,
}) => {
  const [editingProfile, setEditingProfile] = useState(false);
  const [showPeriods, setShowPeriods] = useState(false);
  const [showShareCard, setShowShareCard] = useState(false);
  const [showSyncDrawer, setShowSyncDrawer] = useState(false);

  const [name, setName] = useState(profile.name);
  const [studentId, setStudentId] = useState(profile.studentId);
  const [college, setCollege] = useState(profile.college);
  const [major, setMajor] = useState(profile.major);
  const [termStartDate, setTermStartDate] = useState(profile.termStartDate);

  const uniqueCourseCount = new Set(courses.map((c) => c.name)).size;
  const totalCredits = Array.from(
    new Map(courses.map((c) => [c.name, c.credit])).values()
  ).reduce((a, b) => a + b, 0);

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      name: name.trim() || '紫金学子',
      studentId: studentId.trim(),
      college: college.trim(),
      major: major.trim(),
      termStartDate,
    });
    setEditingProfile(false);
  };

  const handleExportIcs = () => {
    const ics = exportCoursesToIcs(courses, periods, profile.termStartDate, profile.termName);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `南理工课表_${profile.termName.replace(/\s+/g, '_')}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const payload = JSON.stringify({ profile, courses, exportedAt: new Date().toISOString() }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'njust_schedule_backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list: Course[] = Array.isArray(parsed) ? parsed : parsed.courses;
        if (!Array.isArray(list) || list.length === 0) return;
        onApplySyncedCourses(list, 'JSON恢复', `已从备份恢复 ${list.length} 个课程班次`, [], true);
        setShowSyncDrawer(false);
      } catch {
        // ignore invalid file
      }
    };
    reader.readAsText(file);
  };

  const handleWebViewReauth = async () => {
    if (!isNativeAndroid()) return;
    const res = await NjustSyncPlugin.openPortalLogin({
      url: 'https://bkjw.njust.edu.cn/njlgdx/',
      title: '南理工教务会话更新',
    });
    if (res.success && res.html) {
      const parsed = parseNjustQiangzhiHtml(res.html);
      if (parsed.courses.length > 0) {
        const diff = diffCourses(courses, parsed.courses);
        onApplySyncedCourses(
          diff.mergedCourses,
          '教务WebView',
          `已重新授权并同步 ${parsed.courses.length} 个班次`,
          diff.changed.map((c) => `${c.after.name}：${c.reason}`),
          diff.hasChanges
        );
        setShowSyncDrawer(false);
        onQuickSync();
      }
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header Profile Card */}
      <div
        className="px-4 pb-5 text-white shrink-0 relative overflow-hidden"
        style={{ background: theme.primaryGradient, paddingTop: 'calc(var(--safe-top) + 14px)' }}
      >
        <div className="absolute -right-10 -bottom-10 w-40 h-40 rounded-full bg-white/10 pointer-events-none" />
        <div className="flex items-center justify-between relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center text-xl font-black shadow-md">
              {profile.name.slice(0, 1)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold">{profile.name}</h1>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/20">
                  {profile.campus === 'xiaolingwei' ? '孝陵卫校区' : '江阴校区'}
                </span>
              </div>
              <p className="text-xs text-white/85 mt-0.5">{profile.college}</p>
              <p className="text-[11px] text-white/75">
                {profile.major} · 学号 {profile.studentId}
              </p>
            </div>
          </div>
          <button
            onClick={() => setEditingProfile((v) => !v)}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition"
            aria-label="编辑档案"
          >
            <Edit3 className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/15 text-center relative z-10">
          <div>
            <div className="text-base font-extrabold">{uniqueCourseCount}</div>
            <div className="text-[10px] text-white/75">本学期课程</div>
          </div>
          <div>
            <div className="text-base font-extrabold">{totalCredits.toFixed(1)}</div>
            <div className="text-[10px] text-white/75">修读总学分</div>
          </div>
          <div>
            <div className="text-base font-extrabold">第 {currentWeek} 周</div>
            <div className="text-[10px] text-white/75">当前教学周</div>
          </div>
        </div>
      </div>

      {/* Scroll Body */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
        {/* Profile Editor */}
        {editingProfile && (
          <form
            onSubmit={saveProfile}
            className="rounded-3xl p-4 border space-y-2.5 text-xs animate-slide-up"
            style={{ backgroundColor: theme.cardBg, borderColor: theme.primary }}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
                <UserCheck className="w-4 h-4" style={{ color: theme.primary }} />
                编辑南理工学生档案
              </span>
              <button type="button" onClick={() => setEditingProfile(false)}>
                <X className="w-4 h-4" style={{ color: theme.textSecondary }} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="姓名/昵称"
                className="rounded-xl px-3 py-2 border outline-none"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              />
              <input
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="学号"
                className="rounded-xl px-3 py-2 border outline-none"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              />
              <input
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="学院"
                className="rounded-xl px-3 py-2 border outline-none col-span-2"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              />
              <input
                value={major}
                onChange={(e) => setMajor(e.target.value)}
                placeholder="专业"
                className="rounded-xl px-3 py-2 border outline-none"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              />
              <input
                type="date"
                value={termStartDate}
                onChange={(e) => setTermStartDate(e.target.value)}
                title="第一周周一开学日期"
                className="rounded-xl px-3 py-2 border outline-none"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl font-bold text-white"
              style={{ background: theme.primaryGradient }}
            >
              保存个人资料
            </button>
          </form>
        )}

        {/* Clean Background Auto-Sync & Data Management Card */}
        <div
          className="rounded-3xl p-4 border space-y-3"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
              <CloudCog className="w-4 h-4" style={{ color: theme.primary }} />
              后台自动同步与数据
            </h2>
            <span className="text-[10.5px] font-semibold flex items-center gap-1 text-emerald-600">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {settings.autoSyncEnabled ? '运行中' : '已暂停'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold" style={{ color: theme.textPrimary }}>
                后台静默实时更新
              </p>
              <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                切回 App 及每 {settings.syncIntervalMinutes} 分钟静默校验调课变动 · 上次 {lastSyncTime}
              </p>
            </div>
            <label className="inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={settings.autoSyncEnabled}
                onChange={(e) => onUpdateSettings({ autoSyncEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-purple-600 relative transition after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
            </label>
          </div>

          {settings.autoSyncEnabled && (
            <div className="flex items-center justify-between text-xs pt-0.5">
              <span style={{ color: theme.textSecondary }}>静默轮询频率</span>
              <div className="flex gap-1.5">
                {[15, 30, 60].map((m) => (
                  <button
                    key={m}
                    onClick={() => onUpdateSettings({ syncIntervalMinutes: m })}
                    className="px-2.5 py-1 rounded-lg font-semibold border transition"
                    style={
                      settings.syncIntervalMinutes === m
                        ? { backgroundColor: theme.pillBg, borderColor: theme.primary, color: theme.primary }
                        : { backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textSecondary }
                    }
                  >
                    {m}分钟
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Clean Action Rows */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={onQuickSync}
              disabled={isSyncing}
              className="py-2.5 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
              style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} style={{ color: theme.primary }} />
              {isSyncing ? '校准中...' : '立即校准课表'}
            </button>
            <button
              onClick={handleExportIcs}
              className="py-2.5 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
              style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <CalendarArrowDown className="w-3.5 h-3.5 text-emerald-500" />
              导出系统日历
            </button>
          </div>

          <button
            onClick={() => setShowSyncDrawer(true)}
            className="w-full py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-between transition"
            style={{ backgroundColor: theme.surfaceBg, color: theme.textSecondary }}
          >
            <span className="flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" />
              同步记录、教务重授权与数据备份
            </span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Theme Switcher */}
        <div
          className="rounded-3xl p-4 border space-y-3"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
        >
          <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
            <Palette className="w-4 h-4" style={{ color: theme.primary }} />
            南理工专属主题皮肤
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {(Object.keys(THEMES) as ThemeId[]).map((tid) => {
              const t = THEMES[tid];
              const active = settings.theme === tid;
              return (
                <button
                  key={tid}
                  onClick={() => onUpdateSettings({ theme: tid })}
                  className="rounded-2xl p-3 border text-left transition relative overflow-hidden active:scale-[0.98]"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: active ? theme.primary : theme.border,
                    boxShadow: active ? `0 0 0 2px ${theme.primary}33` : 'none',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className="w-8 h-8 rounded-xl shadow-xs"
                      style={{
                        background: `linear-gradient(135deg, ${t.swatch[0]}, ${t.swatch[1]})`,
                      }}
                    />
                    {active && (
                      <span
                        className="w-5 h-5 rounded-full flex items-center justify-center text-white"
                        style={{ backgroundColor: theme.primary }}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold mt-2" style={{ color: theme.textPrimary }}>
                    {t.name}
                  </p>
                  <p className="text-[10px] mt-0.5 truncate" style={{ color: theme.textSecondary }}>
                    {t.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Display & Campus Timetable Settings */}
        <div
          className="rounded-3xl p-4 border space-y-3.5"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
        >
          <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
            <SlidersHorizontal className="w-4 h-4" style={{ color: theme.primary }} />
            课表显示与提醒偏好
          </h2>

          {[
            {
              label: '显示周六 / 周日列',
              desc: '周末无课时可关闭以获得更宽敞的卡片排版',
              checked: settings.showWeekend,
              onChange: (v: boolean) => onUpdateSettings({ showWeekend: v }),
            },
            {
              label: '灰显非本周课程',
              desc: '在当前周网格中用浅灰卡片预览其他周次安排',
              checked: settings.showNonCurrentWeek,
              onChange: (v: boolean) => onUpdateSettings({ showNonCurrentWeek: v }),
            },
            {
              label: '紧凑高密度课表视图',
              desc: '一屏容纳更多节次，减少上下滑动',
              checked: settings.compactMode,
              onChange: (v: boolean) => onUpdateSettings({ compactMode: v }),
            },
            {
              label: '课前本地提醒通知',
              desc: `上课前 ${settings.reminderMinutesBefore} 分钟发送手机状态栏提醒`,
              checked: settings.reminderEnabled,
              onChange: (v: boolean) => onUpdateSettings({ reminderEnabled: v }),
            },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold" style={{ color: theme.textPrimary }}>
                  {row.label}
                </p>
                <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                  {row.desc}
                </p>
              </div>
              <label className="inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={row.checked}
                  onChange={(e) => row.onChange(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-purple-600 relative transition after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
              </label>
            </div>
          ))}

          {settings.reminderEnabled && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <span className="flex items-center gap-1" style={{ color: theme.textSecondary }}>
                <Bell className="w-3.5 h-3.5" /> 提前提醒时间
              </span>
              <div className="flex gap-1.5">
                {[10, 15, 20, 30].map((min) => (
                  <button
                    key={min}
                    onClick={() => onUpdateSettings({ reminderMinutesBefore: min })}
                    className="px-2.5 py-1 rounded-lg font-semibold border"
                    style={
                      settings.reminderMinutesBefore === min
                        ? { backgroundColor: theme.pillBg, borderColor: theme.primary, color: theme.primary }
                        : { backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textSecondary }
                    }
                  >
                    {min}分
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Campus & Period Timetable Preset */}
        <div
          className="rounded-3xl p-4 border space-y-3"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
              <Building2 className="w-4 h-4" style={{ color: theme.primary }} />
              校区与作息时间表
            </h2>
            <button
              onClick={() => setShowPeriods((v) => !v)}
              className="text-xs font-semibold"
              style={{ color: theme.primary }}
            >
              {showPeriods ? '收起节次' : '查看 12 节作息'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'xiaolingwei', label: '孝陵卫校区（本部）', desc: '08:00 / 14:00 / 19:00' },
              { id: 'jiangyin', label: '江阴校区', desc: '08:00 / 13:30 / 18:30' },
            ].map((cp) => {
              const active = profile.campus === cp.id;
              return (
                <button
                  key={cp.id}
                  onClick={() => onSwitchCampusTimetable(cp.id as CampusId)}
                  className="p-3 rounded-2xl border text-left transition"
                  style={{
                    backgroundColor: active ? theme.pillBg : theme.surfaceBg,
                    borderColor: active ? theme.primary : theme.border,
                  }}
                >
                  <p className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    {cp.label}
                  </p>
                  <p className="text-[10px] mt-0.5" style={{ color: theme.textSecondary }}>
                    {cp.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {showPeriods && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 animate-slide-up">
              {periods.map((p) => (
                <div
                  key={p.period}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] flex items-center justify-between border"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border }}
                >
                  <span className="font-bold flex items-center gap-1" style={{ color: theme.textPrimary }}>
                    <Clock className="w-3 h-3" style={{ color: theme.primary }} />
                    {p.label ? '午间' : `第 ${p.period} 节`}
                  </span>
                  <span className="font-mono" style={{ color: theme.textSecondary }}>
                    {p.start}-{p.end}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Share Card Trigger */}
        <button
          onClick={() => setShowShareCard(true)}
          className="w-full py-3.5 rounded-2xl text-xs font-bold text-white shadow-md flex items-center justify-center gap-2 active:scale-[0.99] transition"
          style={{ background: theme.primaryGradient }}
        >
          <Share2 className="w-4 h-4" />
          生成我的南理工学期课表名片
        </button>

        {/* Logout / Switch Account */}
        <button
          onClick={onLogout}
          className="w-full py-3 rounded-2xl text-xs font-bold border border-rose-500/35 bg-rose-500/10 text-rose-500 flex items-center justify-center gap-2 active:scale-[0.99] transition"
        >
          <LogOut className="w-4 h-4" />
          退出登录 / 切换学号（当前：{authSession.studentId}）
        </button>

        <p className="text-center text-[10px] pb-3" style={{ color: theme.textSecondary }}>
          紫金课表 · 南京理工大学定制版 v2.1.0 · 进德修业 志道鼎新
        </p>
      </div>

      {/* Sync History & Advanced Data Drawer */}
      {showSyncDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end justify-center"
          onClick={() => setShowSyncDrawer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl p-5 shadow-2xl animate-slide-up max-h-[82vh] overflow-y-auto space-y-4"
            style={{
              backgroundColor: theme.cardBg,
              paddingBottom: 'calc(var(--safe-bottom) + 20px)',
            }}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300/60 mx-auto" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                同步记录与数据备份
              </h3>
              <button
                onClick={() => setShowSyncDrawer(false)}
                className="p-1.5 rounded-full"
                style={{ backgroundColor: theme.surfaceBg, color: theme.textSecondary }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isNativeAndroid() && (
              <button
                onClick={handleWebViewReauth}
                className="w-full py-2.5 rounded-2xl text-xs font-bold text-white flex items-center justify-center gap-1.5"
                style={{ background: theme.primaryGradient }}
              >
                <Globe className="w-4 h-4" />
                打开南理工教务页面重新授权同步
              </button>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={handleExportJson}
                className="py-2.5 rounded-xl text-[11px] font-semibold border flex flex-col items-center gap-1"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                <Download className="w-4 h-4 text-emerald-500" />
                备份 JSON
              </button>
              <label
                className="py-2.5 rounded-xl text-[11px] font-semibold border flex flex-col items-center gap-1 cursor-pointer"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                <Upload className="w-4 h-4 text-amber-500" />
                恢复 JSON
                <input type="file" accept=".json" onChange={handleImportJsonFile} className="hidden" />
              </label>
              <button
                onClick={() => {
                  onResetDemo();
                  setShowSyncDrawer(false);
                }}
                className="py-2.5 rounded-xl text-[11px] font-semibold border flex flex-col items-center gap-1"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                <RotateCcw className="w-4 h-4" style={{ color: theme.primary }} />
                重置课表
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                最近后台自动同步记录
              </p>
              {syncLogs.slice(0, 8).map((log) => (
                <div
                  key={log.id}
                  className="rounded-2xl p-3 border text-xs"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold" style={{ color: theme.textPrimary }}>
                      {log.source}
                    </span>
                    <span style={{ color: theme.textSecondary }}>{log.timestamp}</span>
                  </div>
                  <p className="mt-1 text-[11px]" style={{ color: theme.textSecondary }}>
                    {log.summary}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Share Card Modal */}
      {showShareCard && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setShowShareCard(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl overflow-hidden shadow-2xl animate-slide-up"
            style={{ background: theme.primaryGradient }}
          >
            <div className="p-6 text-white space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/20 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> 南京理工大学 · 紫金课表
                </span>
                <button onClick={() => setShowShareCard(false)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <h3 className="text-2xl font-black">{profile.name} 的学期课表</h3>
                <p className="text-xs text-white/80 mt-1">
                  {profile.college} · {profile.termName}
                </p>
              </div>
              <div className="rounded-2xl bg-black/20 backdrop-blur-md p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-white/75">所在校区</span>
                  <span className="font-bold">
                    {profile.campus === 'xiaolingwei' ? '南京孝陵卫校区' : '江阴校区'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">本学期修读课程</span>
                  <span className="font-bold">{uniqueCourseCount} 门（{totalCredits.toFixed(1)} 学分）</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">当前进度</span>
                  <span className="font-bold">第 {currentWeek} / {profile.totalWeeks} 教学周</span>
                </div>
              </div>
              <p className="text-[11px] text-white/80 text-center italic">
                “进德修业，志道鼎新” · 截图即可分享给南理工同学
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
