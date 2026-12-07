package com.realenglish.vocabularyninja;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String GAME_URL = "file:///android_asset/game.html";
    private static final int SAVE_PROGRESS = 10;
    private static final int LOAD_PROGRESS = 11;
    private static final int MAX_BACKUP_BYTES = 8 * 1024 * 1024;
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private WebView webView;
    private String pendingBackup;

    @Override
    public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setBlockNetworkLoads(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
        });
        webView.addJavascriptInterface(new ProgressFiles(), "NinjaFiles");
        setContentView(webView);
        webView.loadUrl(GAME_URL);
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        files.shutdownNow();
        webView.removeJavascriptInterface("NinjaFiles");
        webView.destroy();
        super.onDestroy();
    }

    private void chooseFile(Intent intent, int request) {
        try {
            startActivityForResult(intent.addCategory(Intent.CATEGORY_OPENABLE), request);
        } catch (ActivityNotFoundException error) {
            showMessage("This device has no document picker.");
        }
    }

    private void showMessage(String message) {
        runOnUiThread(() -> {
            if (!isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        });
    }

    public final class ProgressFiles {
        @JavascriptInterface
        public void exportProgress(String backup) {
            runOnUiThread(() -> {
                if (pendingBackup != null) return;
                pendingBackup = backup;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, "VocabularyNinja-progress.json");
                chooseFile(intent, SAVE_PROGRESS);
            });
        }

        @JavascriptInterface
        public void importProgress() {
            runOnUiThread(() -> chooseFile(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .setType("*/*"), LOAD_PROGRESS));
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        String backup = pendingBackup;
        if (request == SAVE_PROGRESS) pendingBackup = null;
        if (result != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        if (request == SAVE_PROGRESS && backup != null) {
            files.execute(() -> writeBackup(uri, backup));
        } else if (request == LOAD_PROGRESS) {
            files.execute(() -> readBackup(uri));
        }
    }

    private void writeBackup(Uri uri, String backup) {
        try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
            if (stream == null) throw new IOException("Unable to open document");
            stream.write(backup.getBytes(StandardCharsets.UTF_8));
        } catch (IOException | SecurityException error) {
            showMessage("Could not save the progress backup.");
            return;
        }
        showMessage("Progress backup saved.");
    }

    private void readBackup(Uri uri) {
        try (InputStream stream = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            if (stream == null) throw new IOException("Unable to open document");
            byte[] block = new byte[8192];
            int count;
            while ((count = stream.read(block)) != -1) {
                if (buffer.size() + count > MAX_BACKUP_BYTES) throw new IOException("Backup too large");
                buffer.write(block, 0, count);
            }
            String json = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
            runOnUiThread(() -> {
                if (!isDestroyed()) {
                    webView.evaluateJavascript("window.receiveProgressBackup(" + JSONObject.quote(json) + ")", null);
                }
            });
        } catch (IOException | SecurityException error) {
            showMessage("Could not read the progress backup.");
        }
    }
}
