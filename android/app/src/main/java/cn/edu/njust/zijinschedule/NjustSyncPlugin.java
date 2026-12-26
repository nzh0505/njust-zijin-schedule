package cn.edu.njust.zijinschedule;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Base64;
import android.webkit.CookieManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

@CapacitorPlugin(name = "NjustSync")
public class NjustSyncPlugin extends Plugin {

    private static final String AES_CHARS = "ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678";
    private static final String UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
    private static final String PREF_NAME = "njust_zijin_session_store";
    private static final String KEY_IDS_COOKIES = "ids_cookies_json";
    private static final String KEY_BK_COOKIES = "bk_cookies_json";
    private static final int CASTGC_MAX_AGE_SECONDS = 2592000; // 30 days (matches official IDS Max-Age)
    private static final String DEFAULT_SCHEDULE_URL = "https://bkjw.njust.edu.cn/njlgdx/xskb/xskb_list.do";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final SecureRandom secureRandom = new SecureRandom();

    @PluginMethod
    public void loginWithCredentials(PluginCall call) {
        String studentId = call.getString("studentId", "").trim();
        String password = call.getString("password", "");

        if (studentId.isEmpty() || password.isEmpty()) {
            JSObject err = new JSObject();
            err.put("success", false);
            err.put("code", "EMPTY_FIELDS");
            err.put("message", "请输入完整的学号和密码");
            call.resolve(err);
            return;
        }

        executor.execute(() -> {
            JSObject idsRes = attemptNjustIdsLogin(studentId, password);
            call.resolve(idsRes);
        });
    }

    /**
     * Authenticates directly against NJUST Unified Identity Authentication (WISCOM CAS):
     * https://ids.njust.edu.cn/authserver/login
     * Uses standard AES-128-CBC with dynamic pwdEncryptSalt and execution token.
     */
    private JSObject attemptNjustIdsLogin(String studentId, String password) {
        JSObject result = new JSObject();
        Map<String, String> idsCookies = new LinkedHashMap<>();

        try {
            String serviceUrl = "https://ehall2.njust.edu.cn/login";
            String loginUrl = "https://ids.njust.edu.cn/authserver/login?service="
                    + URLEncoder.encode(serviceUrl, "UTF-8");

            // 1. Check whether CAPTCHA is required for this account (never bypass CAPTCHA)
            HttpURLConnection capConn = (HttpURLConnection) new URL(
                    "https://ids.njust.edu.cn/authserver/checkNeedCaptcha.htl?username="
                            + URLEncoder.encode(studentId, "UTF-8")
            ).openConnection();
            capConn.setRequestMethod("GET");
            capConn.setConnectTimeout(6000);
            capConn.setReadTimeout(7000);
            capConn.setRequestProperty("User-Agent", UA);
            String capBody = readStream(capConn);
            collectCookies(capConn, idsCookies);
            capConn.disconnect();

            if (capBody.contains("\"isNeed\":true")) {
                result.put("success", false);
                result.put("code", "CAPTCHA_REQUIRED");
                result.put("message", "统一身份认证当前要求图形验证码核验，请点击下方「打开官方页面验证登录」");
                return result;
            }

            // 2. GET login page for dynamic pwdEncryptSalt & execution token
            HttpURLConnection getConn = (HttpURLConnection) new URL(loginUrl).openConnection();
            getConn.setRequestMethod("GET");
            getConn.setInstanceFollowRedirects(false);
            getConn.setConnectTimeout(7000);
            getConn.setReadTimeout(8000);
            getConn.setRequestProperty("User-Agent", UA);
            if (!idsCookies.isEmpty()) {
                getConn.setRequestProperty("Cookie", buildCookieHeader(idsCookies));
            }
            String loginPageHtml = readStream(getConn);
            collectCookies(getConn, idsCookies);
            getConn.disconnect();

            String salt = matchGroup(loginPageHtml, "id=\"pwdEncryptSalt\"[^>]*value=\"([^\"]+)\"");
            String execution = matchGroup(loginPageHtml, "name=\"execution\"[^>]*value=\"([^\"]+)\"");

            if (salt == null || execution == null) {
                result.put("success", false);
                result.put("code", "NETWORK_UNREACHABLE");
                result.put("message", "未能解析南理工统一身份认证参数，请检查网络或稍后重试");
                return result;
            }

            // 3. Encrypt password using exact WISCOM encryptAES(password, salt)
            String encryptedPassword = encryptWiscomAes(password, salt);

            String postBody = "username=" + URLEncoder.encode(studentId, "UTF-8")
                    + "&password=" + URLEncoder.encode(encryptedPassword, "UTF-8")
                    + "&captcha="
                    + "&_eventId=submit"
                    + "&cllt=userNameLogin"
                    + "&dllt=generalLogin"
                    + "&lt="
                    + "&execution=" + URLEncoder.encode(execution, "UTF-8")
                    + "&rememberMe=true";

            HttpURLConnection postConn = (HttpURLConnection) new URL(loginUrl).openConnection();
            postConn.setRequestMethod("POST");
            postConn.setDoOutput(true);
            postConn.setInstanceFollowRedirects(false);
            postConn.setConnectTimeout(7000);
            postConn.setReadTimeout(9000);
            postConn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            postConn.setRequestProperty("User-Agent", UA);
            postConn.setRequestProperty("Referer", loginUrl);
            postConn.setRequestProperty("Cookie", buildCookieHeader(idsCookies));

            try (OutputStream os = postConn.getOutputStream()) {
                os.write(postBody.getBytes(StandardCharsets.UTF_8));
            }

            int status = postConn.getResponseCode();
            String location = postConn.getHeaderField("Location");
            collectCookies(postConn, idsCookies);
            String postRespBody = readStream(postConn);
            postConn.disconnect();

            boolean hasTgc = idsCookies.containsKey("CASTGC")
                    || (location != null && location.contains("ticket="));

            if (status != 302 || !hasTgc) {
                String serverTip = matchGroup(postRespBody, "id=\"showErrorTip\"[^>]*>(.*?)</span>");
                if (serverTip != null) {
                    serverTip = serverTip.replaceAll("<[^>]+>", "").trim();
                }
                if (postRespBody.contains("验证码") && (serverTip != null && serverTip.contains("验证码"))) {
                    result.put("success", false);
                    result.put("code", "CAPTCHA_REQUIRED");
                    result.put("message", "系统要求输入图形验证码，请点击下方「打开官方页面验证登录」");
                    return result;
                }
                result.put("success", false);
                result.put("code", "INVALID_CREDENTIALS");
                result.put("message", (serverTip != null && !serverTip.isEmpty())
                        ? serverTip
                        : "学号或智慧理工密码错误，请核对后重试");
                return result;
            }

            // 4. Persist 30-day CASTGC & IDS cookies in BOTH SharedPreferences and WebView CookieManager!
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            persistIdsCookies(idsCookies, cm);

            // 4b. Follow CAS ticket to ehall2.njust.edu.cn and fetch real student name & college
            String studentName = "";
            String college = "";
            String detectedCampus = "xiaolingwei";
            try {
                Map<String, String> ehallCookies = new LinkedHashMap<>();
                String nextUrl = location;
                for (int hop = 0; hop < 6 && nextUrl != null && !nextUrl.isEmpty(); hop++) {
                    URL absUrl = new URL(new URL("https://ehall2.njust.edu.cn"), nextUrl);
                    HttpURLConnection hc = (HttpURLConnection) absUrl.openConnection();
                    hc.setRequestMethod("GET");
                    hc.setInstanceFollowRedirects(false);
                    hc.setConnectTimeout(4500);
                    hc.setReadTimeout(6000);
                    hc.setRequestProperty("User-Agent", UA);
                    if (!ehallCookies.isEmpty()) {
                        hc.setRequestProperty("Cookie", buildCookieHeader(ehallCookies));
                    }
                    int rc = hc.getResponseCode();
                    collectCookies(hc, ehallCookies);
                    String nl = hc.getHeaderField("Location");
                    hc.disconnect();
                    if (rc >= 300 && rc < 400 && nl != null) {
                        nextUrl = new URL(absUrl, nl).toString();
                    } else {
                        break;
                    }
                }
                if (!ehallCookies.isEmpty()) {
                    for (Map.Entry<String, String> entry : ehallCookies.entrySet()) {
                        cm.setCookie("https://ehall2.njust.edu.cn", entry.getKey() + "=" + entry.getValue() + "; Path=/");
                    }
                    cm.flush();
                    HttpURLConnection uc = (HttpURLConnection) new URL("https://ehall2.njust.edu.cn/getLoginUser").openConnection();
                    uc.setRequestMethod("GET");
                    uc.setConnectTimeout(4500);
                    uc.setReadTimeout(6000);
                    uc.setRequestProperty("User-Agent", UA);
                    uc.setRequestProperty("Cookie", buildCookieHeader(ehallCookies));
                    uc.setRequestProperty("X-Requested-With", "XMLHttpRequest");
                    String uBody = readStream(uc);
                    uc.disconnect();
                    String un = matchGroup(uBody, "\"userName\"\\s*:\\s*\"([^\"]+)\"");
                    String dn = matchGroup(uBody, "\"deptName\"\\s*:\\s*\"([^\"]+)\"");
                    String cn = matchGroup(uBody, "\"categoryName\"\\s*:\\s*\"([^\"]+)\"");
                    if (un != null) studentName = un;
                    if (dn != null) college = dn.replaceFirst("^学生/", "");
                    if (cn != null && cn.contains("江阴")) detectedCampus = "jiangyin";
                }
            } catch (Exception ignored) {
                // Best-effort profile enrichment
            }

            // 5. Follow CAS SSO into https://bkjw.njust.edu.cn/njlgdx/indexsso.jsp and fetch REAL schedule, exams & grades!
            String[] bkData = fetchBkjwDataViaCasSso(idsCookies, cm, DEFAULT_SCHEDULE_URL);
            String scheduleHtml = bkData[0];
            String examsHtml = bkData[1];
            String gradesHtml = bkData[2];
            if (!scheduleHtml.contains("kbtable")) {
                scheduleHtml = tryFetchCampusQiangzhiSchedule(studentId, password, cm);
            }

            result.put("success", true);
            result.put("code", "OK");
            result.put("studentId", studentId);
            result.put("studentName", studentName);
            result.put("college", college);
            result.put("campus", detectedCampus);
            result.put("html", scheduleHtml);
            result.put("examsHtml", examsHtml);
            result.put("gradesHtml", gradesHtml);
            result.put("url", DEFAULT_SCHEDULE_URL);
            result.put("message", scheduleHtml.contains("kbtable")
                    ? (!studentName.isEmpty() ? studentName + "，已同步南理工真实课表、考试与成绩" : "智慧理工认证成功，已同步实时教务数据")
                    : (!studentName.isEmpty() ? studentName + "，智慧理工认证成功" : "智慧理工统一身份认证成功"));
            return result;
        } catch (Exception e) {
            result.put("success", false);
            result.put("code", "NETWORK_UNREACHABLE");
            result.put("message", "连接南理工统一身份认证失败，请检查手机网络连接：" + e.getMessage());
            return result;
        }
    }

    /**
     * Uses the authenticated IDS CASTGC session to complete CAS SSO into
     * https://bkjw.njust.edu.cn/njlgdx/indexsso.jsp (works on public internet!)
     * and fetches real xskb_list.do, xsksap_list (exams), and cjcx_list (grades).
     */
    private String[] fetchBkjwDataViaCasSso(
            Map<String, String> idsCookies,
            CookieManager cm,
            String scheduleTargetUrl
    ) throws IOException {
        Map<String, String> bkCookies = new LinkedHashMap<>();
        String curUrl = "https://ids.njust.edu.cn/authserver/login?service="
                + URLEncoder.encode("https://bkjw.njust.edu.cn/njlgdx/indexsso.jsp", "UTF-8");

        for (int hop = 0; hop < 12 && curUrl != null && !curUrl.isEmpty(); hop++) {
            URL urlObj = new URL(curUrl);
            String host = urlObj.getHost();
            HttpURLConnection conn = (HttpURLConnection) urlObj.openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(9000);
            conn.setRequestProperty("User-Agent", UA);

            if ("ids.njust.edu.cn".equalsIgnoreCase(host)) {
                if (!idsCookies.isEmpty()) conn.setRequestProperty("Cookie", buildCookieHeader(idsCookies));
            } else {
                if (!bkCookies.isEmpty()) conn.setRequestProperty("Cookie", buildCookieHeader(bkCookies));
            }

            int code = conn.getResponseCode();
            if ("ids.njust.edu.cn".equalsIgnoreCase(host)) {
                collectCookies(conn, idsCookies);
            } else {
                collectCookies(conn, bkCookies);
            }
            String nextLoc = conn.getHeaderField("Location");
            conn.disconnect();

            if (code >= 300 && code < 400 && nextLoc != null) {
                curUrl = new URL(urlObj, nextLoc).toString();
            } else {
                break;
            }
        }

        // Persist refreshed IDS cookies (if updated) and new BKJW cookies
        if (!idsCookies.isEmpty()) {
            persistIdsCookies(idsCookies, cm);
        }
        if (bkCookies.isEmpty()) {
            return new String[]{"", "", ""};
        }
        persistBkCookies(bkCookies, cm);

        return fetchBkjwTriplet(buildCookieHeader(bkCookies), scheduleTargetUrl);
    }

    /**
     * Fetches schedule (xskb_list.do), exams (xsksap_list), and grades (cjcx_list)
     * with an active bkjw.njust.edu.cn cookie header.
     */
    private String[] fetchBkjwTriplet(String bkCookieStr, String scheduleTargetUrl) throws IOException {
        String[] out = new String[]{"", "", ""};
        if (bkCookieStr == null || bkCookieStr.isEmpty()) return out;

        // 1. Fetch real timetable (disable auto-redirect so expired sessions fail cleanly)
        HttpURLConnection kbConn = (HttpURLConnection) new URL(scheduleTargetUrl).openConnection();
        kbConn.setRequestMethod("GET");
        kbConn.setInstanceFollowRedirects(false);
        kbConn.setConnectTimeout(6000);
        kbConn.setReadTimeout(9000);
        kbConn.setRequestProperty("User-Agent", UA);
        kbConn.setRequestProperty("Cookie", bkCookieStr);
        int kbStatus = kbConn.getResponseCode();
        String kbBody = kbStatus == 200 ? readStream(kbConn) : "";
        kbConn.disconnect();

        if (kbStatus != 200 || !kbBody.contains("kbtable")) {
            return out;
        }
        out[0] = kbBody;

        String activeTerm = extractActiveTerm(kbBody);

        // 2. Fetch real exams (with Referer + fallback to xsksap_query's default selected term if no exam dates found)
        try {
            String examsHtml = postExamsList(bkCookieStr, activeTerm);
            if (!isValidExamsHtml(examsHtml) || !hasExamRows(examsHtml)) {
                String examQueryTerm = fetchExamQueryDefaultTerm(bkCookieStr);
                if (examQueryTerm != null && !examQueryTerm.isEmpty() && !examQueryTerm.equals(activeTerm)) {
                    String retryExams = postExamsList(bkCookieStr, examQueryTerm);
                    if (isValidExamsHtml(retryExams)) {
                        examsHtml = retryExams;
                    }
                }
            }
            if (isValidExamsHtml(examsHtml)) {
                out[1] = examsHtml;
            }
        } catch (Exception ignored) {
            // Best-effort; caller checks validity and may re-auth via CASTGC
        }

        // 3. Fetch real grades (with Referer)
        try {
            HttpURLConnection grConn = (HttpURLConnection) new URL("https://bkjw.njust.edu.cn/njlgdx/kscj/cjcx_list").openConnection();
            grConn.setRequestMethod("POST");
            grConn.setDoOutput(true);
            grConn.setInstanceFollowRedirects(false);
            grConn.setConnectTimeout(6000);
            grConn.setReadTimeout(9000);
            grConn.setRequestProperty("User-Agent", UA);
            grConn.setRequestProperty("Cookie", bkCookieStr);
            grConn.setRequestProperty("Referer", "https://bkjw.njust.edu.cn/njlgdx/kscj/cjcx_query");
            grConn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            try (OutputStream os = grConn.getOutputStream()) {
                os.write("kksj=&kcxz=&kcmc=&xsfs=all".getBytes(StandardCharsets.UTF_8));
            }
            int grStatus = grConn.getResponseCode();
            String grBody = grStatus == 200 ? readStream(grConn) : "";
            grConn.disconnect();
            if (isValidGradesHtml(grBody)) {
                out[2] = grBody;
            }
        } catch (Exception ignored) {
            // Best-effort; caller checks validity and may re-auth via CASTGC
        }

        return out;
    }

    private String postExamsList(String bkCookieStr, String term) throws IOException {
        HttpURLConnection exConn = (HttpURLConnection) new URL("https://bkjw.njust.edu.cn/njlgdx/xsks/xsksap_list").openConnection();
        exConn.setRequestMethod("POST");
        exConn.setDoOutput(true);
        exConn.setInstanceFollowRedirects(false);
        exConn.setConnectTimeout(6000);
        exConn.setReadTimeout(9000);
        exConn.setRequestProperty("User-Agent", UA);
        exConn.setRequestProperty("Cookie", bkCookieStr);
        exConn.setRequestProperty("Referer", "https://bkjw.njust.edu.cn/njlgdx/xsks/xsksap_query");
        exConn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
        try (OutputStream os = exConn.getOutputStream()) {
            os.write(("xqlbmc=&xnxqid=" + URLEncoder.encode(term, "UTF-8") + "&xqlb=").getBytes(StandardCharsets.UTF_8));
        }
        int exStatus = exConn.getResponseCode();
        String exBody = exStatus == 200 ? readStream(exConn) : "";
        exConn.disconnect();
        return exBody;
    }

    private String fetchExamQueryDefaultTerm(String bkCookieStr) {
        try {
            HttpURLConnection qConn = (HttpURLConnection) new URL("https://bkjw.njust.edu.cn/njlgdx/xsks/xsksap_query").openConnection();
            qConn.setRequestMethod("GET");
            qConn.setInstanceFollowRedirects(false);
            qConn.setConnectTimeout(5000);
            qConn.setReadTimeout(7000);
            qConn.setRequestProperty("User-Agent", UA);
            qConn.setRequestProperty("Cookie", bkCookieStr);
            int code = qConn.getResponseCode();
            String html = code == 200 ? readStream(qConn) : "";
            qConn.disconnect();
            String selectHtml = matchGroup(html, "<select[^>]*name=\"xnxqid\"[^>]*>(.*?)</select>");
            if (selectHtml == null) return null;
            String val = matchGroup(selectHtml, "<option[^>]*selected[^>]*value=\"([^\"]+)\"");
            if (val == null) val = matchGroup(selectHtml, "<option[^>]*value=\"([^\"]+)\"[^>]*selected");
            if (val == null) val = matchGroup(selectHtml, "<option[^>]*selected[^>]*>([^<]+)</option>");
            return val != null ? val.trim() : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String extractActiveTerm(String scheduleHtml) {
        String selectHtml = matchGroup(scheduleHtml, "<select[^>]*name=\"xnxq01id\"[^>]*>(.*?)</select>");
        if (selectHtml != null) {
            String val = matchGroup(selectHtml, "<option[^>]*selected[^>]*value=\"([^\"]+)\"");
            if (val == null) val = matchGroup(selectHtml, "<option[^>]*value=\"([^\"]+)\"[^>]*selected");
            if (val == null) val = matchGroup(selectHtml, "<option[^>]*selected[^>]*>([^<]+)</option>");
            if (val != null && !val.trim().isEmpty()) {
                return val.trim();
            }
        }
        return "2026-2027-1";
    }

    private boolean hasExamRows(String html) {
        if (html == null || html.isEmpty()) return false;
        return Pattern.compile("\\d{4}-\\d{2}-\\d{2}\\s+\\d{1,2}:\\d{2}").matcher(html).find();
    }

    private boolean isValidExamsHtml(String html) {
        return html != null
                && !html.isEmpty()
                && !html.contains("pwdEncryptSalt")
                && (html.contains("考试时间") || html.contains("考场"));
    }

    private boolean isValidGradesHtml(String html) {
        return html != null
                && !html.isEmpty()
                && !html.contains("pwdEncryptSalt")
                && (html.contains("开课学期") || html.contains("课程名称"));
    }

    private void persistIdsCookies(Map<String, String> idsCookies, CookieManager cm) {
        saveCookieMap(KEY_IDS_COOKIES, idsCookies);
        try {
            cm.setAcceptCookie(true);
            for (Map.Entry<String, String> entry : idsCookies.entrySet()) {
                // Keep 30-day Max-Age on both root and /authserver so Android WebView CookieManager preserves CASTGC!
                cm.setCookie(
                        "https://ids.njust.edu.cn",
                        entry.getKey() + "=" + entry.getValue() + "; Path=/; Max-Age=" + CASTGC_MAX_AGE_SECONDS + "; Secure"
                );
                if ("CASTGC".equalsIgnoreCase(entry.getKey())) {
                    cm.setCookie(
                            "https://ids.njust.edu.cn/authserver",
                            entry.getKey() + "=" + entry.getValue() + "; Path=/authserver; Max-Age=" + CASTGC_MAX_AGE_SECONDS + "; Secure"
                    );
                }
            }
            cm.flush();
        } catch (Exception ignored) {
            // SharedPreferences remains authoritative fallback
        }
    }

    private void persistBkCookies(Map<String, String> bkCookies, CookieManager cm) {
        saveCookieMap(KEY_BK_COOKIES, bkCookies);
        try {
            cm.setAcceptCookie(true);
            for (Map.Entry<String, String> entry : bkCookies.entrySet()) {
                cm.setCookie(
                        "https://bkjw.njust.edu.cn",
                        entry.getKey() + "=" + entry.getValue() + "; Path=/; Max-Age=86400"
                );
                cm.setCookie(
                        "https://bkjw.njust.edu.cn/njlgdx",
                        entry.getKey() + "=" + entry.getValue() + "; Path=/njlgdx; Max-Age=86400"
                );
            }
            cm.flush();
        } catch (Exception ignored) {
            // SharedPreferences remains authoritative fallback
        }
    }

    private void saveCookieMap(String prefKey, Map<String, String> jar) {
        try {
            if (getContext() == null) return;
            JSONObject obj = new JSONObject();
            for (Map.Entry<String, String> e : jar.entrySet()) {
                if (e.getKey() != null && !e.getKey().isEmpty() && e.getValue() != null) {
                    obj.put(e.getKey(), e.getValue());
                }
            }
            SharedPreferences sp = getContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            sp.edit().putString(prefKey, obj.toString()).apply();
        } catch (Exception ignored) {
            // ignore storage errors
        }
    }

    private Map<String, String> loadCookieMap(String prefKey) {
        Map<String, String> map = new LinkedHashMap<>();
        try {
            if (getContext() == null) return map;
            SharedPreferences sp = getContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            String raw = sp.getString(prefKey, null);
            if (raw == null || raw.isEmpty()) return map;
            JSONObject obj = new JSONObject(raw);
            Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = obj.optString(k, "");
                if (!v.isEmpty()) {
                    map.put(k, v);
                }
            }
        } catch (Exception ignored) {
            // ignore malformed cache
        }
        return map;
    }

    private void mergeCookieHeader(String cookieStr, Map<String, String> target) {
        if (cookieStr == null || cookieStr.isEmpty()) return;
        for (String part : cookieStr.split(";")) {
            int idx = part.indexOf('=');
            if (idx > 0) {
                String k = part.substring(0, idx).trim();
                String v = part.substring(idx + 1).trim();
                if (!k.isEmpty() && !v.isEmpty() && !target.containsKey(k)) {
                    target.put(k, v);
                }
            }
        }
    }

    /**
     * When on campus Wi-Fi / VPN, attempts fast MD5 login against NJUST Qiangzhi intranet nodes
     * (202.119.81.112:9080 / 202.119.81.113:9080) to fetch xskb_list.do immediately.
     */
    private String tryFetchCampusQiangzhiSchedule(String studentId, String password, CookieManager cm) {
        String[] nodes = new String[]{
                "http://202.119.81.112:9080/njlgdx",
                "http://202.119.81.113:9080/njlgdx"
        };
        String md5Upper = md5HexUpper(password);

        for (String base : nodes) {
            try {
                Map<String, String> cookies = new LinkedHashMap<>();
                String verifyUrl = base + "/xk/LoginToXk?method=verify&USERNAME="
                        + URLEncoder.encode(studentId.toUpperCase(), "UTF-8")
                        + "&PASSWORD=" + URLEncoder.encode(md5Upper, "UTF-8");

                HttpURLConnection conn = (HttpURLConnection) new URL(verifyUrl).openConnection();
                conn.setRequestMethod("GET");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(2200);
                conn.setReadTimeout(3000);
                conn.setRequestProperty("User-Agent", UA);
                int code = conn.getResponseCode();
                collectCookies(conn, cookies);
                conn.disconnect();

                if ((code == 302 || code == 200) && !cookies.isEmpty()) {
                    HttpURLConnection kbConn = (HttpURLConnection) new URL(base + "/xskb/xskb_list.do").openConnection();
                    kbConn.setRequestMethod("GET");
                    kbConn.setConnectTimeout(2500);
                    kbConn.setReadTimeout(4000);
                    kbConn.setRequestProperty("User-Agent", UA);
                    kbConn.setRequestProperty("Cookie", buildCookieHeader(cookies));
                    String kbHtml = readStream(kbConn);
                    kbConn.disconnect();

                    if (kbHtml.contains("kbtable")) {
                        for (Map.Entry<String, String> entry : cookies.entrySet()) {
                            cm.setCookie(base, entry.getKey() + "=" + entry.getValue() + "; Path=/");
                        }
                        cm.flush();
                        return kbHtml;
                    }
                }
            } catch (Exception ignored) {
                // Off-campus without VPN: skip quickly
            }
        }
        return "";
    }

    private String encryptWiscomAes(String plainText, String saltKey) throws Exception {
        String trimmedKey = saltKey.trim();
        String randomPrefix = randomAesChars(64);
        String ivStr = randomAesChars(16);

        SecretKeySpec keySpec = new SecretKeySpec(trimmedKey.getBytes(StandardCharsets.UTF_8), "AES");
        IvParameterSpec ivSpec = new IvParameterSpec(ivStr.getBytes(StandardCharsets.UTF_8));

        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(Cipher.ENCRYPT_MODE, keySpec, ivSpec);
        byte[] encrypted = cipher.doFinal((randomPrefix + plainText).getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(encrypted, Base64.NO_WRAP);
    }

    private String randomAesChars(int length) {
        StringBuilder sb = new StringBuilder(length);
        for (int i = 0; i < length; i++) {
            sb.append(AES_CHARS.charAt(secureRandom.nextInt(AES_CHARS.length())));
        }
        return sb.toString();
    }

    private String md5HexUpper(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02X", b & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private String matchGroup(String text, String regex) {
        if (text == null) return null;
        Matcher m = Pattern.compile(regex, Pattern.DOTALL | Pattern.CASE_INSENSITIVE).matcher(text);
        return m.find() ? m.group(1) : null;
    }

    private void collectCookies(HttpURLConnection conn, Map<String, String> jar) {
        Map<String, List<String>> headers = conn.getHeaderFields();
        if (headers == null) return;
        for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase("Set-Cookie")) {
                for (String raw : entry.getValue()) {
                    String nv = raw.split(";", 2)[0].trim();
                    int idx = nv.indexOf('=');
                    if (idx > 0) {
                        jar.put(nv.substring(0, idx).trim(), nv.substring(idx + 1).trim());
                    }
                }
            }
        }
    }

    private String buildCookieHeader(Map<String, String> jar) {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : jar.entrySet()) {
            if (sb.length() > 0) sb.append("; ");
            sb.append(entry.getKey()).append('=').append(entry.getValue());
        }
        return sb.toString();
    }

    private String readStream(HttpURLConnection conn) {
        try {
            int code = conn.getResponseCode();
            InputStream is = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (is == null) return "";
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line).append('\n');
                }
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        if (getContext() != null) {
            getContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit().clear().apply();
        }
        CookieManager.getInstance().removeAllCookies(null);
        CookieManager.getInstance().flush();
        JSObject ret = new JSObject();
        ret.put("cleared", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openPortalLogin(PluginCall call) {
        String url = call.getString("url", "https://bkjw.njust.edu.cn/njlgdx/");
        String title = call.getString("title", "南理工教务同步登录");

        Intent intent = new Intent(getContext(), NjustPortalActivity.class);
        intent.putExtra(NjustPortalActivity.EXTRA_URL, url);
        intent.putExtra(NjustPortalActivity.EXTRA_TITLE, title);
        startActivityForResult(call, intent, "handlePortalResult");
    }

    @ActivityCallback
    private void handlePortalResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            // Sync WebView session cookies (including /authserver CASTGC and /njlgdx JSESSIONID!) into SharedPreferences
            CookieManager cm = CookieManager.getInstance();
            Map<String, String> idsMap = new LinkedHashMap<>();
            mergeCookieHeader(cm.getCookie("https://ids.njust.edu.cn/authserver/login"), idsMap);
            mergeCookieHeader(cm.getCookie("https://ids.njust.edu.cn"), idsMap);
            if (!idsMap.isEmpty()) {
                persistIdsCookies(idsMap, cm);
            }
            Map<String, String> bkMap = new LinkedHashMap<>();
            mergeCookieHeader(cm.getCookie("https://bkjw.njust.edu.cn/njlgdx/"), bkMap);
            mergeCookieHeader(cm.getCookie("https://bkjw.njust.edu.cn"), bkMap);
            if (!bkMap.isEmpty()) {
                persistBkCookies(bkMap, cm);
            }

            ret.put("success", true);
            ret.put("html", result.getData().getStringExtra(NjustPortalActivity.RESULT_HTML));
            ret.put("url", result.getData().getStringExtra(NjustPortalActivity.RESULT_URL));
        } else {
            ret.put("success", false);
            ret.put("cancelled", true);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void silentRefresh(PluginCall call) {
        String targetUrl = call.getString("url", DEFAULT_SCHEDULE_URL);
        executor.execute(() -> {
            JSObject ret = new JSObject();
            try {
                CookieManager cm = CookieManager.getInstance();
                String scheduleHtml = "";
                String examsHtml = "";
                String gradesHtml = "";

                // 1. Try active BKJW cookies from SharedPreferences + WebView CookieManager (/njlgdx & root)
                Map<String, String> bkMap = loadCookieMap(KEY_BK_COOKIES);
                mergeCookieHeader(cm.getCookie("https://bkjw.njust.edu.cn/njlgdx/"), bkMap);
                mergeCookieHeader(cm.getCookie("https://bkjw.njust.edu.cn"), bkMap);
                if (!bkMap.isEmpty()) {
                    String[] fastData = fetchBkjwTriplet(buildCookieHeader(bkMap), targetUrl);
                    scheduleHtml = fastData[0];
                    examsHtml = fastData[1];
                    gradesHtml = fastData[2];
                }

                // 2. If schedule, exams, or grades failed (e.g., bkjw session expired), silently re-SSO via persisted 30-day IDS CASTGC!
                boolean allReady = scheduleHtml.contains("kbtable")
                        && isValidExamsHtml(examsHtml)
                        && isValidGradesHtml(gradesHtml);

                if (!allReady) {
                    Map<String, String> idsMap = loadCookieMap(KEY_IDS_COOKIES);
                    mergeCookieHeader(cm.getCookie("https://ids.njust.edu.cn/authserver/login"), idsMap);
                    mergeCookieHeader(cm.getCookie("https://ids.njust.edu.cn"), idsMap);
                    if (!idsMap.isEmpty()) {
                        String[] refreshed = fetchBkjwDataViaCasSso(idsMap, cm, targetUrl);
                        if (refreshed[0].contains("kbtable")) scheduleHtml = refreshed[0];
                        if (isValidExamsHtml(refreshed[1])) examsHtml = refreshed[1];
                        if (isValidGradesHtml(refreshed[2])) gradesHtml = refreshed[2];
                    }
                }

                if (scheduleHtml.contains("kbtable")) {
                    ret.put("success", true);
                    ret.put("code", "OK");
                    ret.put("html", scheduleHtml);
                    ret.put("examsHtml", examsHtml);
                    ret.put("gradesHtml", gradesHtml);
                    ret.put("url", targetUrl);
                } else {
                    ret.put("success", false);
                    ret.put("code", "SESSION_EXPIRED");
                    ret.put("message", "教务登录会话已过期，请重新验证智慧理工密码以同步最新课表、考试与成绩");
                }
            } catch (IOException ioe) {
                ret.put("success", false);
                ret.put("code", "NETWORK_UNREACHABLE");
                ret.put("message", "网络连接异常，暂时无法访问南理工教务系统：" + ioe.getMessage());
            } catch (Exception e) {
                ret.put("success", false);
                ret.put("code", "NETWORK_UNREACHABLE");
                ret.put("message", "同步异常：" + e.getMessage());
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void openExternalMap(PluginCall call) {
        Double lat = call.getDouble("lat", 32.0296);
        Double lng = call.getDouble("lng", 118.8565);
        String label = call.getString("label", "南京理工大学");

        JSObject ret = new JSObject();
        try {
            String uriStr = "geo:" + lat + "," + lng + "?q=" + lat + "," + lng + "(" + Uri.encode(label) + ")";
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uriStr));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } catch (Exception e) {
            ret.put("opened", false);
        }
        call.resolve(ret);
    }
}
