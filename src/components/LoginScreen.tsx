import React, { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { AuthSession, CampusId, Course, ExamItem, GradeItem } from '../types';
import { ThemeConfig } from '../data/njustData';
import { isNativeAndroid, NjustSyncPlugin, NjustSyncResult } from '../utils/nativeBridge';
import {
  parseNjustExamsHtml,
  parseNjustGradesHtml,
  parseNjustQiangzhiHtml,
} from '../utils/scheduleEngine';

export interface LoginSuccessPayload {
  session: AuthSession;
  campus: CampusId;
  studentName?: string;
  college?: string;
  parsedCourses?: Course[];
  parsedExams?: ExamItem[];
  parsedGrades?: GradeItem[];
  summary: string;
}

interface LoginScreenProps {
  theme: ThemeConfig;
  defaultCampus: CampusId;
  lastStudentId?: string;
  onLoginSuccess: (payload: LoginSuccessPayload) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  theme,
  defaultCampus,
  lastStudentId,
  onLoginSuccess,
}) => {
  const native = isNativeAndroid();
  const [studentId, setStudentId] = useState(lastStudentId && lastStudentId !== '924106840128' ? lastStudentId : '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [campus, setCampus] = useState<CampusId>(defaultCampus);
  const [rememberMe, setRememberMe] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingText, setLoadingText] = useState('正在连接智慧理工统一身份认证...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needWebViewFallback, setNeedWebViewFallback] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const triggerError = (msg: string, allowWebView = false) => {
    setErrorMsg(msg);
    setNeedWebViewFallback(allowWebView);
    setShakeKey((k) => k + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNeedWebViewFallback(false);

    const trimmedId = studentId.trim();
    if (!trimmedId) {
      triggerError('请输入你的南京理工大学学号');
      return;
    }
    if (!password) {
      triggerError('请输入智慧理工统一身份认证密码');
      return;
    }

    setIsSubmitting(true);
    setLoadingText('正在连接智慧理工统一身份认证...');

    try {
      let res: NjustSyncResult;

      if (native) {
        // Real on-device Android native background auth against ids.njust.edu.cn (AES-128-CBC)
        res = await NjustSyncPlugin.loginWithCredentials({
          studentId: trimmedId,
          password,
        });
      } else {
        // Local browser preview calls local Vite middleware -> real ids.njust.edu.cn
        const resp = await fetch('/api/njust-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: trimmedId, password }),
        });
        res = (await resp.json()) as NjustSyncResult;
      }

      if (!res.success) {
        if (res.code === 'CAPTCHA_REQUIRED') {
          triggerError(
            res.message || '系统要求图形验证码核验，请点击下方按钮打开官方页面完成登录',
            native
          );
        } else {
          triggerError(res.message || '学号或密码错误，请核对智慧理工密码后重试');
        }
        return;
      }

      let parsedCourses: Course[] | undefined;
      if (res.html && res.html.includes('kbtable')) {
        const parsed = parseNjustQiangzhiHtml(res.html);
        if (parsed.courses.length > 0) {
          parsedCourses = parsed.courses;
        }
      }
      const parsedExams = res.examsHtml ? parseNjustExamsHtml(res.examsHtml) : [];
      const parsedGrades = res.gradesHtml ? parseNjustGradesHtml(res.gradesHtml) : [];

      onLoginSuccess({
        session: {
          loggedIn: true,
          studentId: trimmedId,
          authMode: 'njust-direct',
          loginAt: new Date().toISOString(),
          rememberMe,
        },
        campus: res.campus || campus,
        studentName: res.studentName || undefined,
        college: res.college || undefined,
        parsedCourses,
        parsedExams,
        parsedGrades,
        summary: parsedCourses
          ? `${res.studentName ? res.studentName + '，' : ''}已同步 ${parsedCourses.length} 节真实课表${parsedGrades.length ? `与 ${parsedGrades.length} 门成绩` : ''}`
          : `${res.studentName ? res.studentName + '，' : ''}学号 ${trimmedId} 智慧理工认证成功`,
      });
    } catch (err) {
      triggerError(
        `登录服务连接异常：${err instanceof Error ? err.message : '请检查网络连接后重试'}`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleWebViewFallback = async () => {
    if (!native) return;
    setIsSubmitting(true);
    setLoadingText('正在打开南理工官方教务认证页...');
    try {
      const res = await NjustSyncPlugin.openPortalLogin({
        url: 'https://bkjw.njust.edu.cn/njlgdx/',
        title: '南理工教务官方登录',
      });
      if (res.success && res.html) {
        const parsed = parseNjustQiangzhiHtml(res.html);
        onLoginSuccess({
          session: {
            loggedIn: true,
            studentId: studentId.trim() || '南理工学子',
            authMode: 'webview',
            loginAt: new Date().toISOString(),
            rememberMe,
          },
          campus,
          parsedCourses: parsed.courses.length > 0 ? parsed.courses : undefined,
          summary:
            parsed.courses.length > 0
              ? `教务网页认证成功，已提取 ${parsed.courses.length} 个班次`
              : '教务网页认证成功',
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoPreview = () => {
    onLoginSuccess({
      session: {
        loggedIn: true,
        studentId: '924106840128',
        authMode: 'demo',
        loginAt: new Date().toISOString(),
        rememberMe: false,
      },
      campus,
      summary: '已进入离线演示预览模式',
    });
  };

  return (
    <div
      className="h-full w-full flex flex-col justify-between overflow-y-auto no-scrollbar relative"
      style={{
        background: theme.primaryGradient,
        paddingTop: 'calc(var(--safe-top) + 26px)',
        paddingBottom: 'calc(var(--safe-bottom) + 20px)',
      }}
    >
      {/* Decorative soft ambient shapes */}
      <div className="absolute -top-16 -right-14 w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" />
      <div className="absolute top-36 -left-20 w-52 h-52 rounded-full bg-amber-300/12 blur-2xl pointer-events-none" />

      {/* Brand Header */}
      <div className="px-6 pt-3 pb-5 text-white relative z-10 text-center">
        <div className="w-16 h-16 mx-auto rounded-3xl bg-white/18 backdrop-blur-md border border-white/30 shadow-xl flex items-center justify-center">
          <CalendarDays className="w-9 h-9 text-white" />
        </div>
        <h1 className="text-2xl font-black tracking-tight mt-3.5">紫金课表 · 南理工</h1>
        <p className="text-xs text-white/85 mt-1 tracking-wide">
          南京理工大学智慧理工统一身份认证
        </p>
        <div className="inline-flex items-center gap-1.5 mt-2.5 px-3 py-1 rounded-full bg-black/20 border border-white/15 text-[10.5px] text-white/90">
          <Sparkles className="w-3 h-3 text-amber-300" />
          进德修业 · 志道鼎新
        </div>
      </div>

      {/* Main Frosted Login Card */}
      <div className="px-4 relative z-10 flex-1 flex flex-col justify-center">
        <div
          key={shakeKey}
          className={`rounded-3xl p-5 shadow-2xl border backdrop-blur-xl ${
            shakeKey > 0 ? 'animate-shake' : 'animate-slide-up'
          }`}
          style={{
            backgroundColor: theme.isDark ? 'rgba(22, 27, 44, 0.96)' : 'rgba(255, 255, 255, 0.97)',
            borderColor: theme.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.8)',
          }}
        >
          <div className="mb-4">
            <h2 className="text-base font-bold" style={{ color: theme.textPrimary }}>
              学号密码登录
            </h2>
            <p className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
              后台直连 ids.njust.edu.cn 官方认证，校验通过自动进入
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {/* Student ID */}
            <div>
              <label className="text-xs font-semibold block mb-1.5" style={{ color: theme.textPrimary }}>
                学号
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: theme.textSecondary }}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="username"
                  value={studentId}
                  onChange={(e) => {
                    setStudentId(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="请输入南理工学号"
                  className="w-full pl-10 pr-3.5 py-3 rounded-2xl border text-sm outline-none transition focus:ring-2 focus:ring-purple-500/35"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: errorMsg ? '#F43F5E' : theme.border,
                    color: theme.textPrimary,
                  }}
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="text-xs font-semibold block mb-1.5" style={{ color: theme.textPrimary }}>
                智慧理工密码
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: theme.textSecondary }}
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="请输入智慧理工统一身份认证密码"
                  className="w-full pl-10 pr-10 py-3 rounded-2xl border text-sm outline-none transition focus:ring-2 focus:ring-purple-500/35"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: errorMsg ? '#F43F5E' : theme.border,
                    color: theme.textPrimary,
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
                  style={{ color: theme.textSecondary }}
                  aria-label="显示或隐藏密码"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Campus Selector + Remember Me */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5 text-xs">
                <Building2 className="w-3.5 h-3.5" style={{ color: theme.primary }} />
                <button
                  type="button"
                  onClick={() => setCampus('xiaolingwei')}
                  className="px-2 py-1 rounded-lg font-semibold transition"
                  style={
                    campus === 'xiaolingwei'
                      ? { backgroundColor: theme.pillBg, color: theme.primary }
                      : { color: theme.textSecondary }
                  }
                >
                  孝陵卫
                </button>
                <button
                  type="button"
                  onClick={() => setCampus('jiangyin')}
                  className="px-2 py-1 rounded-lg font-semibold transition"
                  style={
                    campus === 'jiangyin'
                      ? { backgroundColor: theme.pillBg, color: theme.primary }
                      : { color: theme.textSecondary }
                  }
                >
                  江阴
                </button>
              </div>

              <label
                className="flex items-center gap-1.5 text-xs cursor-pointer select-none"
                style={{ color: theme.textSecondary }}
              >
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="accent-purple-700 w-3.5 h-3.5 rounded"
                />
                <span>记住登录</span>
              </label>
            </div>

            {/* Error Alert Banner */}
            {errorMsg && (
              <div
                role="alert"
                className="rounded-2xl p-3 bg-rose-500/12 border border-rose-500/35 text-xs text-rose-600 dark:text-rose-300 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <p className="font-medium leading-relaxed">{errorMsg}</p>
                </div>
                {needWebViewFallback && native && (
                  <button
                    type="button"
                    onClick={handleWebViewFallback}
                    className="w-full py-2 rounded-xl bg-rose-500 text-white font-bold text-xs shadow-xs"
                  >
                    打开官方教务页面核验登录
                  </button>
                )}
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 rounded-2xl text-sm font-bold text-white shadow-lg active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-75"
              style={{ background: theme.primaryGradient }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{loadingText}</span>
                </>
              ) : (
                <span>登 录</span>
              )}
            </button>
          </form>

          <div className="mt-4 pt-3 border-t flex items-center justify-between text-[11px]" style={{ borderColor: theme.border }}>
            <span style={{ color: theme.textSecondary }}>支持公网与校园网直接认证</span>
            <button
              type="button"
              onClick={handleDemoPreview}
              className="font-semibold hover:underline"
              style={{ color: theme.primary }}
            >
              游客演示体验
            </button>
          </div>
        </div>
      </div>

      {/* Security Notice */}
      <div className="px-6 pt-4 text-center text-[11px] text-white/75 relative z-10 flex items-center justify-center gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        <span>密码经官方 AES 加密直连南理工认证中心，本地不存明文</span>
      </div>
    </div>
  );
};
