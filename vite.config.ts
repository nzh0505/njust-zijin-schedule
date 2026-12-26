import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const AES_CHARS = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';
function randomAesStr(len: number) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += AES_CHARS[crypto.randomInt(AES_CHARS.length)];
  }
  return out;
}

function encryptWiscomAes(plain: string, salt: string) {
  const key = Buffer.from(salt.trim(), 'utf8');
  const iv = Buffer.from(randomAesStr(16), 'utf8');
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
  return cipher.update(randomAesStr(64) + plain, 'utf8', 'base64') + cipher.final('base64');
}

function createNjustAuthMiddleware(): Plugin {
  // Session cookie cache for live background refresh in local browser preview
  const liveIdsCookies = new Map<string, string>();
  const liveBkCookies = new Map<string, string>();
  const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36';

  const toHeader = (map: Map<string, string>) =>
    Array.from(map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

  const collectSetCookies = (headers: Headers, target: Map<string, string>) => {
    const list = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() || [];
    for (const c of list) {
      const nv = c.split(';')[0];
      const i = nv.indexOf('=');
      if (i > 0) target.set(nv.slice(0, i).trim(), nv.slice(i + 1).trim());
    }
  };

  const isValidExamsHtml = (html: string) =>
    Boolean(html && !html.includes('pwdEncryptSalt') && (html.includes('考试时间') || html.includes('考场')));

  const isValidGradesHtml = (html: string) =>
    Boolean(html && !html.includes('pwdEncryptSalt') && (html.includes('开课学期') || html.includes('课程名称')));

  const extractActiveTerm = (scheduleHtml: string) => {
    const sel = scheduleHtml.match(/<select[^>]*name="xnxq01id"[^>]*>([\s\S]*?)<\/select>/i)?.[1] || '';
    return (
      sel.match(/<option[^>]*selected[^>]*value="([^"]+)"/i)?.[1] ||
      sel.match(/<option[^>]*value="([^"]+)"[^>]*selected/i)?.[1] ||
      sel.match(/<option[^>]*selected[^>]*>([^<]+)<\/option>/i)?.[1]?.trim() ||
      '2026-2027-1'
    );
  };

  const fetchTripletWithBkCookies = async () => {
    let scheduleHtml = '';
    let examsHtml = '';
    let gradesHtml = '';
    if (liveBkCookies.size === 0) return { scheduleHtml, examsHtml, gradesHtml };

    const cookieHeader = toHeader(liveBkCookies);
    const kbRes = await fetch('https://bkjw.njust.edu.cn/njlgdx/xskb/xskb_list.do', {
      redirect: 'manual',
      headers: { 'User-Agent': ua, Cookie: cookieHeader },
    });
    if (kbRes.status !== 200) return { scheduleHtml, examsHtml, gradesHtml };
    const kbText = await kbRes.text();
    if (!kbText.includes('kbtable')) return { scheduleHtml, examsHtml, gradesHtml };
    scheduleHtml = kbText;

    const activeTerm = extractActiveTerm(scheduleHtml);
    const postExams = async (term: string) => {
      const r = await fetch('https://bkjw.njust.edu.cn/njlgdx/xsks/xsksap_list', {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'User-Agent': ua,
          Cookie: cookieHeader,
          Referer: 'https://bkjw.njust.edu.cn/njlgdx/xsks/xsksap_query',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: `xqlbmc=&xnxqid=${encodeURIComponent(term)}&xqlb=`,
      });
      return r.status === 200 ? await r.text() : '';
    };

    const [exResp, grResp] = await Promise.allSettled([
      postExams(activeTerm),
      fetch('https://bkjw.njust.edu.cn/njlgdx/kscj/cjcx_list', {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'User-Agent': ua,
          Cookie: cookieHeader,
          Referer: 'https://bkjw.njust.edu.cn/njlgdx/kscj/cjcx_query',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: 'kksj=&kcxz=&kcmc=&xsfs=all',
      }).then((r) => (r.status === 200 ? r.text() : '')),
    ]);

    if (exResp.status === 'fulfilled') {
      let exText = exResp.value;
      const hasExamDates = /\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(exText);
      if (!isValidExamsHtml(exText) || !hasExamDates) {
        try {
          const qRes = await fetch('https://bkjw.njust.edu.cn/njlgdx/xsks/xsksap_query', {
            redirect: 'manual',
            headers: { 'User-Agent': ua, Cookie: cookieHeader },
          });
          if (qRes.status === 200) {
            const qHtml = await qRes.text();
            const qSel = qHtml.match(/<select[^>]*name="xnxqid"[^>]*>([\s\S]*?)<\/select>/i)?.[1] || '';
            const qTerm =
              qSel.match(/<option[^>]*selected[^>]*value="([^"]+)"/i)?.[1] ||
              qSel.match(/<option[^>]*value="([^"]+)"[^>]*selected/i)?.[1] ||
              qSel.match(/<option[^>]*selected[^>]*>([^<]+)<\/option>/i)?.[1]?.trim();
            if (qTerm && qTerm !== activeTerm) {
              exText = await postExams(qTerm);
            }
          }
        } catch {
          // ignore fallback error
        }
      }
      if (isValidExamsHtml(exText)) examsHtml = exText;
    }

    if (grResp.status === 'fulfilled' && isValidGradesHtml(grResp.value)) {
      gradesHtml = grResp.value;
    }

    return { scheduleHtml, examsHtml, gradesHtml };
  };

  const fetchBkjwAll = async () => {
    let { scheduleHtml, examsHtml, gradesHtml } = await fetchTripletWithBkCookies();

    const allReady = Boolean(scheduleHtml && isValidExamsHtml(examsHtml) && isValidGradesHtml(gradesHtml));
    if (!allReady && liveIdsCookies.size > 0) {
      liveBkCookies.clear();
      let curUrl: string | null =
        'https://ids.njust.edu.cn/authserver/login?service=' +
        encodeURIComponent('https://bkjw.njust.edu.cn/njlgdx/indexsso.jsp');

      for (let hop = 0; hop < 12 && curUrl; hop++) {
        const host = new URL(curUrl).hostname;
        const cookieStr = host === 'ids.njust.edu.cn' ? toHeader(liveIdsCookies) : toHeader(liveBkCookies);
        const rh = await fetch(curUrl, {
          redirect: 'manual',
          headers: { 'User-Agent': ua, Cookie: cookieStr },
        });
        if (host === 'ids.njust.edu.cn') collectSetCookies(rh.headers, liveIdsCookies);
        else collectSetCookies(rh.headers, liveBkCookies);

        const nl = rh.headers.get('location');
        if (rh.status >= 300 && rh.status < 400 && nl) {
          curUrl = new URL(nl, curUrl).toString();
        } else {
          break;
        }
      }

      if (liveBkCookies.size > 0) {
        const refreshed = await fetchTripletWithBkCookies();
        if (refreshed.scheduleHtml) scheduleHtml = refreshed.scheduleHtml;
        if (refreshed.examsHtml) examsHtml = refreshed.examsHtml;
        if (refreshed.gradesHtml) gradesHtml = refreshed.gradesHtml;
      }
    }

    return { scheduleHtml, examsHtml, gradesHtml };
  };

  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const sendJson = (status: number, payload: Record<string, unknown>) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(payload));
    };

    if (req.url === '/api/njust-refresh' && req.method === 'POST') {
      try {
        const { scheduleHtml, examsHtml, gradesHtml } = await fetchBkjwAll();
        if (scheduleHtml) {
          return sendJson(200, { success: true, code: 'OK', html: scheduleHtml, examsHtml, gradesHtml });
        }
        return sendJson(200, {
          success: false,
          code: 'SESSION_EXPIRED',
          message: '教务登录会话已过期，请重新验证智慧理工密码以同步最新课表、考试与成绩',
        });
      } catch (err) {
        return sendJson(200, {
          success: false,
          code: 'NETWORK_UNREACHABLE',
          message: `连接教务失败：${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    if (req.url !== '/api/njust-auth' || req.method !== 'POST') {
      return next();
    }

    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const { studentId = '', password = '' } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const user = String(studentId).trim();
      const pass = String(password);

      if (!user || !pass) {
        return sendJson(200, { success: false, code: 'EMPTY_FIELDS', message: '请输入完整的学号和密码' });
      }

      const cookieMap = new Map<string, string>();
      const addCookies = (headers: Headers) => collectSetCookies(headers, cookieMap);
      const cookieHeader = () => toHeader(cookieMap);

      // 1. Check CAPTCHA requirement (never bypass)
      const capRes = await fetch(
        `https://ids.njust.edu.cn/authserver/checkNeedCaptcha.htl?username=${encodeURIComponent(user)}`,
        { headers: { 'User-Agent': ua } }
      );
      addCookies(capRes.headers);
      const capText = await capRes.text();
      if (capText.includes('"isNeed":true')) {
        return sendJson(200, {
          success: false,
          code: 'CAPTCHA_REQUIRED',
          message: '统一身份认证当前要求图形验证码核验，请在手机 APK 中使用官方页面验证登录',
        });
      }

      // 2. Fetch salt & execution token
      const loginUrl =
        'https://ids.njust.edu.cn/authserver/login?service=' +
        encodeURIComponent('https://ehall2.njust.edu.cn/login');
      const r1 = await fetch(loginUrl, {
        redirect: 'manual',
        headers: { 'User-Agent': ua, Cookie: cookieHeader() },
      });
      addCookies(r1.headers);
      const h1 = await r1.text();
      const salt = h1.match(/id="pwdEncryptSalt"[^>]*value="([^"]+)"/)?.[1];
      const execution = h1.match(/name="execution"[^>]*value="([^"]+)"/)?.[1];

      if (!salt || !execution) {
        return sendJson(200, {
          success: false,
          code: 'NETWORK_UNREACHABLE',
          message: '未能获取南理工统一身份认证加密参数，请稍后重试',
        });
      }

      // 3. Submit AES-encrypted password
      const form = new URLSearchParams({
        username: user,
        password: encryptWiscomAes(pass, salt),
        captcha: '',
        _eventId: 'submit',
        cllt: 'userNameLogin',
        dllt: 'generalLogin',
        lt: '',
        execution,
        rememberMe: 'true',
      });

      const r2 = await fetch(loginUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Cookie: cookieHeader(),
          Referer: loginUrl,
          'User-Agent': ua,
        },
        body: form.toString(),
      });
      addCookies(r2.headers);
      const loc = r2.headers.get('location') || '';
      const hasTgc = cookieMap.has('CASTGC') || loc.includes('ticket=');

      if (r2.status !== 302 || !hasTgc) {
        const b2 = await r2.text();
        const tip = b2
          .match(/id="showErrorTip"[^>]*>([\s\S]*?)<\/span>/)?.[1]
          ?.replace(/<[^>]+>/g, '')
          .trim();
        return sendJson(200, {
          success: false,
          code: tip && tip.includes('验证码') ? 'CAPTCHA_REQUIRED' : 'INVALID_CREDENTIALS',
          message: tip || '学号或智慧理工密码错误，请核对后重试',
        });
      }

      // 4. Follow CAS ticket to ehall2.njust.edu.cn and fetch real student profile (name, college, campus)
      let studentName = '';
      let college = '';
      let detectedCampus: 'xiaolingwei' | 'jiangyin' = 'xiaolingwei';
      try {
        const ehallCookies = new Map<string, string>();
        const addEhall = (headers: Headers) => {
          const list = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() || [];
          for (const c of list) {
            const nv = c.split(';')[0];
            const i = nv.indexOf('=');
            if (i > 0) ehallCookies.set(nv.slice(0, i).trim(), nv.slice(i + 1).trim());
          }
        };
        const ehallCookieHeader = () =>
          Array.from(ehallCookies.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join('; ');

        let nextUrl = loc;
        for (let hop = 0; hop < 6 && nextUrl; hop++) {
          const abs = new URL(nextUrl, 'https://ehall2.njust.edu.cn').toString();
          const rh = await fetch(abs, {
            redirect: 'manual',
            headers: { 'User-Agent': ua, Cookie: ehallCookieHeader() },
          });
          addEhall(rh.headers);
          const nl = rh.headers.get('location');
          if (rh.status >= 300 && rh.status < 400 && nl) {
            nextUrl = new URL(nl, abs).toString();
          } else {
            break;
          }
        }

        const uRes = await fetch('https://ehall2.njust.edu.cn/getLoginUser', {
          headers: {
            'User-Agent': ua,
            Cookie: ehallCookieHeader(),
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
        if (uRes.ok) {
          const uJson = (await uRes.json()) as {
            data?: { userName?: string; deptName?: string; categoryName?: string };
          };
          studentName = uJson?.data?.userName || '';
          college = (uJson?.data?.deptName || '').replace(/^学生\//, '');
          const cat = uJson?.data?.categoryName || '';
          if (cat.includes('江阴')) detectedCampus = 'jiangyin';
        }
      } catch {
        // Profile enrichment is best-effort
      }

      // Persist IDS cookies in memory for subsequent /api/njust-refresh calls
      liveIdsCookies.clear();
      liveBkCookies.clear();
      cookieMap.forEach((v, k) => liveIdsCookies.set(k, v));

      // 5. Follow CAS SSO into bkjw and fetch REAL timetable, exams & grades!
      const { scheduleHtml, examsHtml, gradesHtml } = await fetchBkjwAll();

      return sendJson(200, {
        success: true,
        code: 'OK',
        studentId: user,
        studentName,
        college,
        campus: detectedCampus,
        html: scheduleHtml,
        examsHtml,
        gradesHtml,
        message: scheduleHtml
          ? `${studentName ? studentName + '，' : ''}已同步教务实时课表与考试`
          : studentName
            ? `${studentName}，智慧理工认证成功`
            : '智慧理工统一身份认证成功',
      });
    } catch (err) {
      return sendJson(200, {
        success: false,
        code: 'NETWORK_UNREACHABLE',
        message: `无法连接南理工统一身份认证：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  return {
    name: 'njust-local-auth-proxy',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), createNjustAuthMiddleware()],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
