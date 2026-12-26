import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Compass,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MapPin,
  User,
  X,
} from 'lucide-react';
import {
  AppSettings,
  AuthSession,
  CampusId,
  Course,
  ExamItem,
  GradeItem,
  PeriodTime,
  StudentProfile,
  SyncLogEntry,
  TabId,
  TodoItem,
} from './types';
import {
  DEFAULT_COURSES,
  DEFAULT_EXAMS,
  DEFAULT_GRADES,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  DEFAULT_TODOS,
  INITIAL_SYNC_LOGS,
  NJUST_JIANGYIN_PERIODS,
  NJUST_XIAOLINGWEI_PERIODS,
  THEMES,
} from './data/njustData';
import { matchLandmarkByLocation } from './data/campusMapData';
import {
  diffCourses,
  getCurrentWeekNumber,
  migrateLegacyNjustCourses,
  parseNjustExamsHtml,
  parseNjustGradesHtml,
  parseNjustQiangzhiHtml,
} from './utils/scheduleEngine';
import {
  isNativeAndroid,
  NjustSyncPlugin,
  NjustSyncResult,
  sendScheduleAlertNotification,
  syncStatusBarTheme,
} from './utils/nativeBridge';
import { ScheduleView } from './components/ScheduleView';
import { CampusMapView } from './components/CampusMapView';
import { ToolsView } from './components/ToolsView';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { LoginScreen, LoginSuccessPayload } from './components/LoginScreen';

const STORAGE_KEYS = {
  auth: 'njust_zijin_v1_auth',
  courses: 'njust_zijin_v1_courses',
  exams: 'njust_zijin_v1_exams',
  todos: 'njust_zijin_v1_todos',
  grades: 'njust_zijin_v1_grades',
  profile: 'njust_zijin_v1_profile',
  settings: 'njust_zijin_v1_settings',
  logs: 'njust_zijin_v1_logs',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatNowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function App() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    loadJson<AuthSession | null>(STORAGE_KEYS.auth, null)
  );
  const [activeTab, setActiveTab] = useState<TabId>('schedule');
  const [courses, setCourses] = useState<Course[]>(() =>
    migrateLegacyNjustCourses(loadJson(STORAGE_KEYS.courses, DEFAULT_COURSES))
  );
  const [exams, setExams] = useState<ExamItem[]>(() => loadJson(STORAGE_KEYS.exams, DEFAULT_EXAMS));
  const [todos, setTodos] = useState<TodoItem[]>(() => loadJson(STORAGE_KEYS.todos, DEFAULT_TODOS));
  const [grades, setGrades] = useState<GradeItem[]>(() => loadJson(STORAGE_KEYS.grades, DEFAULT_GRADES));
  const [profile, setProfile] = useState<StudentProfile>(() => {
    const saved = loadJson(STORAGE_KEYS.profile, DEFAULT_PROFILE);
    // Auto-migrate previous default term start date so Week 16 takes effect immediately
    if (saved.termStartDate === '2026-09-07') {
      return { ...saved, termStartDate: DEFAULT_PROFILE.termStartDate };
    }
    return saved;
  });
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS)
  );
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>(() =>
    loadJson(STORAGE_KEYS.logs, INITIAL_SYNC_LOGS)
  );

  const [now, setNow] = useState<Date>(() => new Date());
  const currentRealWeek = useMemo(
    () => getCurrentWeekNumber(profile.termStartDate, profile.totalWeeks, now),
    [profile.termStartDate, profile.totalWeeks, now]
  );
  const [selectedWeek, setSelectedWeek] = useState<number>(currentRealWeek);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>(() => formatNowHHMM());
  const [recentChangeBanner, setRecentChangeBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<{ title: string; body?: string } | null>(null);

  // Map focus state when jumping from Schedule / Exam
  const [focusedLandmarkId, setFocusedLandmarkId] = useState<string | null>(null);
  const [focusedRoomLabel, setFocusedRoomLabel] = useState<string | null>(null);

  // Session expiration & quick in-place re-auth modal
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [showReauthModal, setShowReauthModal] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [showReauthPassword, setShowReauthPassword] = useState(false);
  const [reauthSubmitting, setReauthSubmitting] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [reauthNeedWebView, setReauthNeedWebView] = useState(false);

  const lastBgCheckRef = useRef<number>(0);
  const isSyncingRef = useRef<boolean>(false);
  const coursesRef = useRef<Course[]>(courses);
  coursesRef.current = courses;
  const examsRef = useRef<ExamItem[]>(exams);
  examsRef.current = exams;
  const gradesRef = useRef<GradeItem[]>(grades);
  gradesRef.current = grades;

  const theme = THEMES[settings.theme] || THEMES.zijin;
  const periods: PeriodTime[] =
    profile.campus === 'jiangyin' ? NJUST_JIANGYIN_PERIODS : NJUST_XIAOLINGWEI_PERIODS;

  const showToast = useCallback((title: string, body?: string) => {
    setToast({ title, body });
    window.setTimeout(() => {
      setToast((curr) => (curr?.title === title ? null : curr));
    }, 3200);
  }, []);

  // Persist states
  useEffect(() => {
    if (authSession && authSession.rememberMe) {
      localStorage.setItem(STORAGE_KEYS.auth, JSON.stringify(authSession));
    } else if (!authSession) {
      localStorage.removeItem(STORAGE_KEYS.auth);
    }
  }, [authSession]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.courses, JSON.stringify(courses)), [courses]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.exams, JSON.stringify(exams)), [exams]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.todos, JSON.stringify(todos)), [todos]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.grades, JSON.stringify(grades)), [grades]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile)), [profile]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings)), [settings]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.logs, JSON.stringify(syncLogs.slice(0, 25))), [syncLogs]);

  // Sync Android StatusBar color
  useEffect(() => {
    syncStatusBarTheme(theme.primary, theme.isDark);
  }, [theme]);

  // Live clock tick every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const appendLog = useCallback((entry: Omit<SyncLogEntry, 'id' | 'timestamp'>) => {
    const full: SyncLogEntry = {
      ...entry,
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: `今天 ${formatNowHHMM()}`,
    };
    setSyncLogs((prev) => [full, ...prev].slice(0, 25));
    setLastSyncTime(formatNowHHMM());
  }, []);

  const applySyncedPayload = useCallback(
    async (
      res: NjustSyncResult,
      source: SyncLogEntry['source'],
      silent: boolean
    ) => {
      const changeMsgs: string[] = [];
      let latestCourseCount = coursesRef.current.length;
      let latestExamCount = examsRef.current.length;
      let latestGradeCount = gradesRef.current.length;

      if (res.html && res.html.includes('kbtable')) {
        // Auto-update termName when bkjw switches to a new academic semester (e.g., 2026-2027-2)
        const termSel = res.html.match(/<select[^>]*name="xnxq01id"[^>]*>([\s\S]*?)<\/select>/i)?.[1] || '';
        const detectedTermCode =
          termSel.match(/<option[^>]*selected[^>]*value="([^"]+)"/i)?.[1] ||
          termSel.match(/<option[^>]*value="([^"]+)"[^>]*selected/i)?.[1] ||
          termSel.match(/<option[^>]*selected[^>]*>([^<]+)<\/option>/i)?.[1]?.trim();
        if (detectedTermCode) {
          const tm = detectedTermCode.match(/^(\d{4}-\d{4})-(\d+)$/);
          if (tm) {
            const nextTermName = `${tm[1]}学年 第${tm[2]}学期`;
            setProfile((prev) => (prev.termName === nextTermName ? prev : { ...prev, termName: nextTermName }));
          }
        }

        const parsed = parseNjustQiangzhiHtml(res.html);
        if (parsed.courses.length > 0) {
          const diff = diffCourses(coursesRef.current, parsed.courses);
          latestCourseCount = diff.mergedCourses.length;
          if (diff.hasChanges) {
            setCourses(diff.mergedCourses);
            const details = [
              ...diff.changed.map((c) => `${c.after.name}：${c.reason}`),
              ...diff.added.map((a) => `新增：${a.name} @ ${a.location}`),
            ];
            changeMsgs.push(details[0] || `课表更新 ${diff.changed.length + diff.added.length} 处`);
          }
        }
      }

      // Real-time exam sync (preserving manually added custom exams!)
      if (res.examsHtml) {
        const incomingRealExams = parseNjustExamsHtml(res.examsHtml);
        const customManualExams = examsRef.current.filter((e) => !e.id.startsWith('real-ex-'));
        const prevRealExams = examsRef.current.filter((e) => e.id.startsWith('real-ex-'));
        const prevRealKeySet = new Set(
          prevRealExams.map((e) => `${e.courseName}|${e.date}|${e.startTime}|${e.endTime}|${e.location}|${e.seat || ''}`)
        );
        const newlyPublished = incomingRealExams.filter(
          (e) => !prevRealKeySet.has(`${e.courseName}|${e.date}|${e.startTime}|${e.endTime}|${e.location}|${e.seat || ''}`)
        );
        const nextExams = [...incomingRealExams, ...customManualExams];
        latestExamCount = nextExams.length;
        setExams(nextExams);
        if (newlyPublished.length === 1) {
          changeMsgs.push(
            `考试更新：${newlyPublished[0].courseName}（${newlyPublished[0].date} ${newlyPublished[0].location}）`
          );
        } else if (newlyPublished.length > 1) {
          changeMsgs.push(`新增/更新 ${newlyPublished.length} 场考试（${newlyPublished[0].courseName} 等）`);
        }
      }

      // Real-time grades sync (preserving manually added simulated grades!)
      if (res.gradesHtml) {
        const incomingRealGrades = parseNjustGradesHtml(res.gradesHtml);
        const customManualGrades = gradesRef.current.filter((g) => !g.id.startsWith('real-g-'));
        const prevRealGrades = gradesRef.current.filter((g) => g.id.startsWith('real-g-'));
        const prevGradeKeySet = new Set(
          prevRealGrades.map((g) => `${g.term}|${g.courseName}|${g.scoreLabel || g.score}|${g.credit}`)
        );
        const newlyPublishedGrades = incomingRealGrades.filter(
          (g) => !prevGradeKeySet.has(`${g.term}|${g.courseName}|${g.scoreLabel || g.score}|${g.credit}`)
        );
        if (incomingRealGrades.length > 0 || prevRealGrades.length > 0) {
          const nextGrades = [...incomingRealGrades, ...customManualGrades];
          latestGradeCount = nextGrades.length;
          setGrades(nextGrades);
        }
        if (newlyPublishedGrades.length === 1) {
          const g = newlyPublishedGrades[0];
          changeMsgs.push(`新成绩：${g.courseName}（${g.scoreLabel ? g.scoreLabel : `${g.score}分`}）`);
        } else if (newlyPublishedGrades.length > 1) {
          const g = newlyPublishedGrades[0];
          changeMsgs.push(`更新 ${newlyPublishedGrades.length} 门成绩（${g.courseName} 等）`);
        }
      }

      setSessionExpiredNotice(false);

      if (changeMsgs.length > 0) {
        const summary = changeMsgs.join('；');
        setRecentChangeBanner(summary);
        appendLog({ source, status: 'changed', summary, details: changeMsgs });
        await sendScheduleAlertNotification('南理工教务实时更新', summary);
        showToast('教务数据已同步更新', summary);
        return;
      }

      appendLog({
        source,
        status: 'success',
        summary: `同步校验完成（${latestCourseCount} 节课程 · ${latestExamCount} 场考试 · ${latestGradeCount} 门成绩均为最新）`,
      });
      if (!silent) {
        showToast(
          '教务数据已是最新',
          `已实时核验 ${latestCourseCount} 节课程 · ${latestExamCount} 场考试 · ${latestGradeCount} 门成绩`
        );
      }
    },
    [appendLog, showToast]
  );

  // Silent invisible background sync for timetable + exams + grades
  const runBackgroundSync = useCallback(
    async (silent = true) => {
      if (isSyncingRef.current) return;
      if (authSession?.authMode === 'demo') {
        if (!silent) {
          showToast('当前为游客演示模式', '请使用南理工学号密码登录后同步真实教务数据');
        }
        return;
      }
      isSyncingRef.current = true;
      setIsSyncing(true);
      lastBgCheckRef.current = Date.now();
      try {
        let res: NjustSyncResult = { success: false, code: 'SESSION_EXPIRED', message: '暂无活跃教务会话' };

        if (isNativeAndroid()) {
          res = await NjustSyncPlugin.silentRefresh({
            url: 'https://bkjw.njust.edu.cn/njlgdx/xskb/xskb_list.do',
          });
        } else {
          const resp = await fetch('/api/njust-refresh', { method: 'POST' });
          res = (await resp.json()) as NjustSyncResult;
        }

        if (!res.success) {
          const isExpired =
            res.code === 'SESSION_EXPIRED' || (res.message || '').includes('过期') || (res.message || '').includes('会话');
          if (isExpired) {
            setSessionExpiredNotice(true);
            appendLog({
              source: '自动轮询检查',
              status: 'info',
              summary: '教务登录会话已失效，需重新验证智慧理工密码以拉取最新数据',
            });
            if (!silent) {
              setReauthError(null);
              setReauthNeedWebView(false);
              setReauthPassword('');
              setShowReauthModal(true);
            }
          } else {
            appendLog({
              source: '自动轮询检查',
              status: 'info',
              summary: res.message || '暂时无法连接南理工教务系统',
            });
            if (!silent) {
              showToast('教务同步失败', res.message || '请检查手机网络连接后重试');
            }
          }
          return;
        }

        await applySyncedPayload(res, '自动轮询检查', silent);
      } catch (err) {
        if (!silent) {
          showToast(
            '教务同步失败',
            err instanceof Error ? err.message : '当前网络异常，已保留本地最新数据'
          );
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [authSession, applySyncedPayload, appendLog, showToast]
  );

  const handleQuickReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sid = (authSession?.studentId || profile.studentId || '').trim();
    if (!sid || !reauthPassword) {
      setReauthError('请输入智慧理工统一身份认证密码');
      return;
    }
    setReauthSubmitting(true);
    setReauthError(null);
    setReauthNeedWebView(false);
    try {
      let res: NjustSyncResult;
      if (isNativeAndroid()) {
        res = await NjustSyncPlugin.loginWithCredentials({
          studentId: sid,
          password: reauthPassword,
        });
      } else {
        const resp = await fetch('/api/njust-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: sid, password: reauthPassword }),
        });
        res = (await resp.json()) as NjustSyncResult;
      }

      if (!res.success) {
        setReauthNeedWebView(res.code === 'CAPTCHA_REQUIRED' && isNativeAndroid());
        setReauthError(res.message || '密码错误或认证失败，请重试');
        return;
      }

      setReauthPassword('');
      setShowReauthModal(false);
      await applySyncedPayload(res, '自动轮询检查', false);
    } catch (err) {
      setReauthError(`认证连接异常：${err instanceof Error ? err.message : '请检查网络'}`);
    } finally {
      setReauthSubmitting(false);
    }
  };

  const handleQuickReauthWebView = async () => {
    if (!isNativeAndroid()) return;
    setReauthSubmitting(true);
    setReauthError(null);
    try {
      const res = await NjustSyncPlugin.openPortalLogin({
        url: 'https://bkjw.njust.edu.cn/njlgdx/',
        title: '南理工教务官方验证',
      });
      if (res.success) {
        setShowReauthModal(false);
        setReauthPassword('');
        setReauthNeedWebView(false);
        await runBackgroundSync(false);
      }
    } finally {
      setReauthSubmitting(false);
    }
  };

  // Automatic background sync: cold launch + periodic interval + app foreground resume!
  useEffect(() => {
    if (!authSession?.loggedIn || authSession.authMode === 'demo' || !settings.autoSyncEnabled) return;

    // Cold launch immediate background check (skipped right after fresh login which sets lastBgCheckRef)
    let launchTimer: number | undefined;
    if (lastBgCheckRef.current === 0) {
      launchTimer = window.setTimeout(() => {
        runBackgroundSync(true);
      }, 650);
    }

    const ms = Math.max(5, settings.syncIntervalMinutes) * 60 * 1000;
    const intervalId = window.setInterval(() => {
      runBackgroundSync(true);
    }, ms);

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastBgCheckRef.current;
        if (elapsed > 60 * 1000) {
          runBackgroundSync(true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    document.addEventListener('resume', handleResume);
    window.addEventListener('focus', handleResume);

    return () => {
      if (launchTimer !== undefined) window.clearTimeout(launchTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleResume);
      document.removeEventListener('resume', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, [authSession, settings.autoSyncEnabled, settings.syncIntervalMinutes, runBackgroundSync]);

  const handleLoginSuccess = (payload: LoginSuccessPayload) => {
    setAuthSession(payload.session);
    setProfile((p) => ({
      ...p,
      studentId: payload.session.studentId,
      campus: payload.campus,
      ...(payload.studentName ? { name: payload.studentName } : {}),
      ...(payload.college ? { college: payload.college } : {}),
    }));
    if (payload.session.authMode === 'demo') {
      setCourses(DEFAULT_COURSES);
      setExams(DEFAULT_EXAMS);
      setGrades(DEFAULT_GRADES);
      setTodos(DEFAULT_TODOS);
    } else {
      // Real NJUST account: never pollute with fake demo exams, grades, or todos!
      if (payload.parsedCourses && payload.parsedCourses.length > 0) {
        setCourses(payload.parsedCourses);
      }
      if (payload.parsedExams !== undefined) {
        setExams(payload.parsedExams);
      } else {
        setExams([]);
      }
      if (payload.parsedGrades !== undefined) {
        setGrades(payload.parsedGrades);
      } else {
        setGrades([]);
      }
      // Strip any default demo todo IDs (td-1..td-4) while preserving user-added todos
      setTodos((prev) => prev.filter((t) => !/^td-[1-4]$/.test(t.id)));
    }
    setSessionExpiredNotice(false);
    setActiveTab('schedule');
    lastBgCheckRef.current = Date.now();
    appendLog({
      source: payload.session.authMode === 'webview' ? '教务WebView' : '自动轮询检查',
      status: 'success',
      summary: payload.summary,
    });
    showToast('欢迎回到紫金课表', payload.summary);
  };

  const handleLogout = async () => {
    if (isNativeAndroid()) {
      try {
        await NjustSyncPlugin.clearSession();
      } catch {
        // ignore
      }
    }
    localStorage.removeItem(STORAGE_KEYS.auth);
    setAuthSession(null);
    setRecentChangeBanner(null);
    setActiveTab('schedule');
  };

  const handleApplySyncedCourses = (
    nextCourses: Course[],
    source: SyncLogEntry['source'],
    summary: string,
    details: string[],
    hasChanges: boolean
  ) => {
    setCourses(nextCourses);
    if (hasChanges && details[0]) setRecentChangeBanner(details[0]);
    appendLog({
      source,
      status: hasChanges ? 'changed' : 'success',
      summary,
      details,
    });
    showToast('同步完成', summary);
  };

  const handleLocateBuilding = (locationText: string, buildingId?: string) => {
    const matched = buildingId || matchLandmarkByLocation(locationText, profile.campus)?.id || 'building-4';
    setFocusedLandmarkId(matched);
    setFocusedRoomLabel(locationText);
    setActiveTab('map');
  };

  const handleSaveCourse = (course: Course) => {
    setCourses((prev) => {
      const idx = prev.findIndex((c) => c.id === course.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = course;
        return copy;
      }
      return [...prev, course];
    });
    showToast('已保存课程', `${course.name} @ ${course.location}`);
  };

  const handleDeleteCourse = (id: string) => {
    setCourses((prev) => prev.filter((c) => c.id !== id));
    showToast('已删除课程');
  };

  const handleSwitchCampusTimetable = (campus: CampusId) => {
    setProfile((p) => ({ ...p, campus }));
    showToast(
      `已切换至${campus === 'xiaolingwei' ? '孝陵卫校区' : '江阴校区'}`,
      '作息时间表与默认校园地图已同步更新'
    );
  };

  const pendingTodoCount = todos.filter((t) => !t.completed).length;

  return (
    <div
      className="h-full w-full flex justify-center overflow-hidden"
      style={{ backgroundColor: theme.isDark ? '#070910' : '#E7E3F0' }}
    >
      {/* Mobile App Container */}
      <div
        className="w-full max-w-[460px] h-full flex flex-col relative overflow-hidden shadow-2xl"
        style={{ backgroundColor: theme.surfaceBg, color: theme.textPrimary }}
      >
        {/* Floating Toast Notification */}
        {toast && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] w-[88%] max-w-[400px] pointer-events-none">
            <div className="rounded-2xl px-4 py-3 bg-slate-900/92 text-white shadow-xl backdrop-blur-md border border-white/15 animate-slide-up">
              <p className="text-xs font-bold">{toast.title}</p>
              {toast.body && <p className="text-[11px] text-white/80 mt-0.5">{toast.body}</p>}
            </div>
          </div>
        )}

        {/* Active View Area */}
        {!authSession?.loggedIn ? (
          <LoginScreen
            theme={theme}
            defaultCampus={profile.campus}
            lastStudentId={profile.studentId}
            onLoginSuccess={handleLoginSuccess}
          />
        ) : (
          <>
            <main className="flex-1 min-h-0 overflow-hidden">
              {activeTab === 'schedule' && (
                <ScheduleView
                  courses={courses}
                  periods={periods}
                  profile={profile}
                  settings={settings}
                  theme={theme}
                  currentRealWeek={currentRealWeek}
                  selectedWeek={selectedWeek}
                  setSelectedWeek={setSelectedWeek}
                  now={now}
                  isSyncing={isSyncing}
                  lastSyncTime={lastSyncTime}
                  autoSyncEnabled={settings.autoSyncEnabled}
                  recentChangeBanner={recentChangeBanner}
                  onDismissBanner={() => setRecentChangeBanner(null)}
                  onQuickSync={() => runBackgroundSync(false)}
                  onSaveCourse={handleSaveCourse}
                  onDeleteCourse={handleDeleteCourse}
                  onLocateBuilding={handleLocateBuilding}
                />
              )}

              {activeTab === 'map' && (
                <CampusMapView
                  theme={theme}
                  defaultCampus={profile.campus}
                  courses={courses}
                  currentWeek={currentRealWeek}
                  focusedLandmarkId={focusedLandmarkId}
                  focusedRoomLabel={focusedRoomLabel}
                  onClearFocus={() => {
                    setFocusedLandmarkId(null);
                    setFocusedRoomLabel(null);
                  }}
                />
              )}

              {activeTab === 'tools' && (
                <ToolsView
                  theme={theme}
                  courses={courses}
                  currentWeek={currentRealWeek}
                  exams={exams}
                  todos={todos}
                  grades={grades}
                  isSyncing={isSyncing}
                  lastSyncTime={lastSyncTime}
                  sessionExpiredNotice={sessionExpiredNotice}
                  onRefreshExams={() => runBackgroundSync(false)}
                  onOpenReauth={() => {
                    setReauthError(null);
                    setReauthPassword('');
                    setShowReauthModal(true);
                  }}
                  onAddExam={(ex) => setExams((prev) => [...prev, ex])}
                  onDeleteExam={(id) => setExams((prev) => prev.filter((e) => e.id !== id))}
                  onAddTodo={(td) => setTodos((prev) => [td, ...prev])}
                  onToggleTodo={(id) =>
                    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)))
                  }
                  onDeleteTodo={(id) => setTodos((prev) => prev.filter((t) => t.id !== id))}
                  onAddGrade={(g) => setGrades((prev) => [g, ...prev])}
                  onDeleteGrade={(id) => setGrades((prev) => prev.filter((g) => g.id !== id))}
                  onLocateBuilding={handleLocateBuilding}
                />
              )}

              {activeTab === 'profile' && (
                <ProfileSettingsView
                  theme={theme}
                  profile={profile}
                  settings={settings}
                  authSession={authSession}
                  courses={courses}
                  periods={periods}
                  currentWeek={currentRealWeek}
                  isSyncing={isSyncing}
                  lastSyncTime={lastSyncTime}
                  syncLogs={syncLogs}
                  onUpdateProfile={(partial) => setProfile((p) => ({ ...p, ...partial }))}
                  onUpdateSettings={(partial) => setSettings((s) => ({ ...s, ...partial }))}
                  onSwitchCampusTimetable={handleSwitchCampusTimetable}
                  onQuickSync={() => runBackgroundSync(false)}
                  onApplySyncedCourses={handleApplySyncedCourses}
                  onResetDemo={() => {
                    setCourses(DEFAULT_COURSES);
                    setRecentChangeBanner(null);
                    appendLog({
                      source: 'JSON恢复',
                      status: 'info',
                      summary: '已恢复南京理工大学标准演示课表',
                    });
                    showToast('已恢复默认演示课表');
                  }}
                  onLogout={handleLogout}
                />
              )}
            </main>

            {/* Quick In-Place Re-Auth Modal when CASTGC expires */}
            {showReauthModal && (
              <div
                className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-xs flex items-center justify-center p-5"
                onClick={() => !reauthSubmitting && setShowReauthModal(false)}
              >
                <form
                  onSubmit={handleQuickReauthSubmit}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-sm rounded-3xl p-5 shadow-2xl border space-y-3.5 animate-slide-up"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                        教务会话已过期 · 快速验证
                      </h3>
                      <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: theme.textSecondary }}>
                        学号 {authSession?.studentId || profile.studentId}，验证后自动保存 30 天免登会话并立即同步最新课表、考试与成绩
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={reauthSubmitting}
                      onClick={() => setShowReauthModal(false)}
                      className="p-1.5 rounded-full"
                      style={{ backgroundColor: theme.surfaceBg, color: theme.textSecondary }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="relative">
                    <Lock
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                      style={{ color: theme.textSecondary }}
                    />
                    <input
                      type={showReauthPassword ? 'text' : 'password'}
                      autoFocus
                      value={reauthPassword}
                      onChange={(e) => {
                        setReauthPassword(e.target.value);
                        if (reauthError) setReauthError(null);
                      }}
                      placeholder="请输入智慧理工密码"
                      className="w-full pl-10 pr-10 py-3 rounded-2xl border text-sm outline-none focus:ring-2 focus:ring-purple-500/35"
                      style={{
                        backgroundColor: theme.surfaceBg,
                        borderColor: reauthError ? '#F43F5E' : theme.border,
                        color: theme.textPrimary,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowReauthPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
                      style={{ color: theme.textSecondary }}
                    >
                      {showReauthPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {reauthError && (
                    <div className="rounded-xl px-3 py-2 bg-rose-500/12 border border-rose-500/30 text-[11px] text-rose-600 space-y-2">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                        <span>{reauthError}</span>
                      </div>
                      {reauthNeedWebView && isNativeAndroid() && (
                        <button
                          type="button"
                          onClick={handleQuickReauthWebView}
                          className="w-full py-2 rounded-lg bg-rose-500 text-white font-bold text-[11px]"
                        >
                          打开官方教务页面核验登录
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={reauthSubmitting}
                    className="w-full py-3 rounded-2xl text-xs font-bold text-white shadow-md flex items-center justify-center gap-2 disabled:opacity-75"
                    style={{ background: theme.primaryGradient }}
                  >
                    {reauthSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        正在同步最新教务数据...
                      </>
                    ) : (
                      '验证并立即同步'
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* Clean 4-Tab Bottom Glassmorphic Navigation Bar */}
            <nav
              className="shrink-0 border-t px-3 pt-1.5 backdrop-blur-lg grid grid-cols-4 gap-2 z-30"
              style={{
                backgroundColor: theme.isDark ? 'rgba(22, 27, 44, 0.94)' : 'rgba(255, 255, 255, 0.94)',
                borderColor: theme.border,
                paddingBottom: 'calc(var(--safe-bottom) + 6px)',
              }}
            >
              {[
                { id: 'schedule', label: '课表', icon: CalendarDays, badge: 0 },
                { id: 'map', label: '校园地图', icon: MapPin, badge: 0 },
                { id: 'tools', label: '百宝箱', icon: Compass, badge: pendingTodoCount },
                { id: 'profile', label: '我的', icon: User, badge: 0 },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as TabId)}
                    className="flex flex-col items-center justify-center py-1 rounded-2xl transition relative active:scale-95"
                    style={{
                      color: active ? theme.primary : theme.textSecondary,
                      backgroundColor: active ? theme.pillBg : 'transparent',
                    }}
                  >
                    <div className="relative">
                      <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                      {tab.badge > 0 && (
                        <span className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </div>
                    <span className={`text-[10px] mt-0.5 ${active ? 'font-bold' : 'font-medium'}`}>
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
