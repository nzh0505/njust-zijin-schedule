package cn.edu.njust.zijinschedule;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONTokener;

public class NjustPortalActivity extends AppCompatActivity {

    public static final String EXTRA_URL = "portal_url";
    public static final String EXTRA_TITLE = "portal_title";
    public static final String RESULT_HTML = "result_html";
    public static final String RESULT_URL = "result_url";

    private WebView webView;
    private ProgressBar progressBar;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String targetUrl = getIntent().getStringExtra(EXTRA_URL);
        if (targetUrl == null || targetUrl.isEmpty()) {
            targetUrl = "http://bkjw.njust.edu.cn";
        }
        String titleText = getIntent().getStringExtra(EXTRA_TITLE);
        if (titleText == null || titleText.isEmpty()) {
            titleText = "南理工教务同步登录";
        }

        // Build clean native UI programmatically (zero XML bloat, adapts to all screens)
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        root.setFitsSystemWindows(true);

        // Top NJUST Purple Toolbar
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setBackgroundColor(Color.parseColor("#5B2A86"));
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        int padH = dp(12);
        int padV = dp(10);
        toolbar.setPadding(padH, padV, padH, padV);

        Button closeBtn = new Button(this);
        closeBtn.setText("返回");
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        closeBtn.setBackgroundColor(Color.parseColor("#33FFFFFF"));
        closeBtn.setPadding(dp(10), dp(4), dp(10), dp(4));
        closeBtn.setMinimumWidth(0);
        closeBtn.setMinimumHeight(0);
        closeBtn.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });

        TextView titleView = new TextView(this);
        titleView.setText(titleText);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setTypeface(null, Typeface.BOLD);
        titleView.setSingleLine(true);
        titleView.setPadding(dp(10), 0, dp(10), 0);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        );
        titleView.setLayoutParams(titleParams);

        Button extractBtn = new Button(this);
        extractBtn.setText("提取课表");
        extractBtn.setTextColor(Color.parseColor("#5B2A86"));
        extractBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        extractBtn.setTypeface(null, Typeface.BOLD);
        extractBtn.setBackgroundColor(Color.WHITE);
        extractBtn.setPadding(dp(12), dp(6), dp(12), dp(6));
        extractBtn.setMinimumWidth(0);
        extractBtn.setMinimumHeight(0);
        extractBtn.setOnClickListener(v -> extractScheduleHtml());

        toolbar.addView(closeBtn);
        toolbar.addView(titleView);
        toolbar.addView(extractBtn);

        // Helper hint banner
        TextView tipBar = new TextView(this);
        tipBar.setText("请登录南理工教务并进入「个人课表/学期理论课表」页面后，点击右上角「提取课表」");
        tipBar.setTextColor(Color.parseColor("#4C1D95"));
        tipBar.setBackgroundColor(Color.parseColor("#F3E8FF"));
        tipBar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tipBar.setPadding(dp(12), dp(6), dp(12), dp(6));

        // Loading progress bar
        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3)
        ));

        // WebView
        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        ));

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setSupportZoom(true);
        ws.setBuiltInZoomControls(true);
        ws.setDisplayZoomControls(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                }
            }
        });

        root.addView(toolbar);
        root.addView(tipBar);
        root.addView(progressBar);
        root.addView(webView);
        setContentView(root);

        webView.loadUrl(targetUrl);
    }

    private void extractScheduleHtml() {
        // Inspect main document AND any same-origin iframes for Qiangzhi #kbtable
        String js = "(function(){"
                + "try {"
                + "  var t = document.querySelector('#kbtable');"
                + "  if (t) return document.documentElement.outerHTML;"
                + "  var frames = document.querySelectorAll('iframe, frame');"
                + "  for (var i = 0; i < frames.length; i++) {"
                + "    try {"
                + "      var fd = frames[i].contentDocument;"
                + "      if (fd && fd.querySelector('#kbtable')) {"
                + "        return fd.documentElement.outerHTML;"
                + "      }"
                + "    } catch(e) {}"
                + "  }"
                + "  return document.documentElement.outerHTML;"
                + "} catch(err) { return ''; }"
                + "})()";

        webView.evaluateJavascript(js, value -> {
            CookieManager.getInstance().flush();
            String decoded = "";
            if (value != null && !value.equals("null")) {
                try {
                    Object parsed = new JSONTokener(value).nextValue();
                    if (parsed instanceof String) {
                        decoded = (String) parsed;
                    }
                } catch (Exception e) {
                    decoded = value;
                }
            }
            if (decoded.isEmpty()) {
                Toast.makeText(this, "页面仍在加载中，请稍候重试", Toast.LENGTH_SHORT).show();
                return;
            }
            Intent data = new Intent();
            data.putExtra(RESULT_HTML, decoded);
            data.putExtra(RESULT_URL, webView.getUrl());
            setResult(RESULT_OK, data);
            finish();
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()
        );
    }
}
