package ua.shveya.zarplata;

import android.app.Activity;
import android.os.Bundle;
import android.util.AtomicFile;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** Оболочка: весь интерфейс в assets/index.html, данные в файле data.json. */
public class MainActivity extends Activity {
    private WebView web;

    /** Доступен странице как window.Store. */
    static class Store {
        private final AtomicFile file;

        Store(File dir) {
            file = new AtomicFile(new File(dir, "data.json"));
        }

        /** Пустая строка — данных ещё нет; null — файл есть, но не прочитался. */
        @JavascriptInterface
        public synchronized String load() {
            try {
                return new String(file.readFully(), "UTF-8");
            } catch (FileNotFoundException e) {
                return "";
            } catch (IOException e) {
                return null;
            }
        }

        @JavascriptInterface
        public synchronized boolean save(String json) {
            FileOutputStream out = null;
            try {
                out = file.startWrite();
                out.write(json.getBytes("UTF-8"));
                file.finishWrite(out);
                return true;
            } catch (IOException e) {
                if (out != null) file.failWrite(out);
                return false;
            }
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFFF3F1EC);
        web.getSettings().setJavaScriptEnabled(true);
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Store(getFilesDir()), "Store");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("onBack()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
