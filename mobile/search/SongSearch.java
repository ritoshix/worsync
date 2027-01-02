package app.worsync.chords;

import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.*;
import android.widget.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name="SongSearch")
public class SongSearch extends Plugin {
    private Dialog dialog;
    private static final int ORANGE = 0xffff884f, DARK = 0xff141416;
    private int dp(int n) { return Math.round(n * getContext().getResources().getDisplayMetrics().density); }
    private GradientDrawable surface(int color) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(13));
        return bg;
    }
    private Button button(String title) {
        Button b = new Button(getActivity());
        b.setText(title);
        b.setAllCaps(false);
        b.setTextSize(13);
        b.setTextColor(Color.WHITE);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(11),0,dp(11),0);
        b.setBackground(surface(0xff29292d));
        return b;
    }
    private static boolean allowed(Uri uri) {
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || host == null || uri.getUserInfo()!=null || uri.getPort()!=-1) return false;
        for (String site : new String[]{"ultimate-guitar.com","genius.com","arkjuander.com","worshipchords.com"})
            if (host.equals(site) || host.endsWith("." + site)) return true;
        return host.equals("www.google.com") && "/search".equals(uri.getPath());
    }
    @PluginMethod public void open(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (dialog != null) { call.reject("Search already open"); return; }
            try { new Screen(call).show(); }
            catch (Exception e) { dialog = null; call.reject("Search unavailable",e); }
        });
    }
    @Override protected void handleOnDestroy() {
        if (dialog != null) dialog.dismiss();
    }
    private class Screen {
        final PluginCall call;
        final JSONArray providers;
        final EditText query = new EditText(getActivity());
        final TextView address = new TextView(getActivity());
        final LinearLayout tabs = new LinearLayout(getActivity());
        // The site has its own WebView. Never expose the Capacitor bridge to it.
        final WebView page = new WebView(getActivity());
        int selected;
        String action = "close";
        Screen(PluginCall call) {
            this.call = call;
            providers = call.getArray("sources");
            selected = call.getInt("index",0);
        }
        void finish(String result) { action = result; dialog.dismiss(); }
        void back() { if (page.canGoBack()) page.goBack(); else finish("close"); }
        void search(int index) {
            String term = query.getText().toString().trim();
            if (term.isEmpty()) { query.setError("Enter a title or artist"); return; }
            JSONObject provider = providers.optJSONObject(index);
            if (provider == null) return;
            Uri uri = Uri.parse(provider.optString("prefix") + Uri.encode(term));
            if (!allowed(uri)) return;
            selected = index;
            for (int i=0;i<tabs.getChildCount();i++) {
                Button tab = (Button)tabs.getChildAt(i);
                tab.setTextColor(i==index ? ORANGE : Color.WHITE);
                tab.setBackground(surface(i==index ? 0xff46291f : 0xff242427));
                tab.setSelected(i==index);
            }
            tabs.post(() -> {
                View tab = tabs.getChildAt(selected);
                tab.requestRectangleOnScreen(new android.graphics.Rect(0,0,tab.getWidth(),tab.getHeight()));
            });
            getActivity().getSystemService(InputMethodManager.class).hideSoftInputFromWindow(query.getWindowToken(),0);
            page.requestFocus();
            address.setText("Searching…");
            page.loadUrl(uri.toString());
        }
        void show() {
            dialog = new Dialog(getActivity(),android.R.style.Theme_Material_NoActionBar);
            LinearLayout root = new LinearLayout(getActivity());
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(DARK);
            root.setOnApplyWindowInsetsListener((v,insets) -> {
                v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
                return insets;
            });
            LinearLayout top = new LinearLayout(getActivity());
            top.setPadding(dp(6),dp(6),dp(6),dp(6));
            Button prev=button("Back"), close=button("Close");
            prev.setOnClickListener(v->back());
            close.setOnClickListener(v->finish("close"));
            query.setSingleLine();
            query.setTextSize(16);
            query.setHint("Song or artist");
            query.setTextColor(Color.WHITE);
            query.setHintTextColor(Color.LTGRAY);
            query.setBackground(surface(0xff202022));
            query.setPadding(dp(10),0,dp(10),0);
            query.setText(call.getString("query",""));
            query.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
            query.setOnEditorActionListener((v,id,event)->{search(selected);return true;});
            top.addView(prev,-2,dp(46));
            LinearLayout.LayoutParams entry = new LinearLayout.LayoutParams(0,dp(46),1);
            entry.setMargins(dp(5),0,dp(5),0);
            top.addView(query,entry);
            top.addView(close,-2,dp(46));
            root.addView(top);
            HorizontalScrollView strip = new HorizontalScrollView(getActivity());
            for(int i=0;i<providers.length();i++) {
                int index=i;
                Button tab=button(providers.optJSONObject(i).optString("name"));
                tab.setOnClickListener(v->search(index));
                LinearLayout.LayoutParams cell=new LinearLayout.LayoutParams(-2,dp(42));
                cell.setMarginStart(dp(5));
                tabs.addView(tab,cell);
            }
            strip.addView(tabs);
            root.addView(strip);
            LinearLayout info = new LinearLayout(getActivity());
            info.setGravity(Gravity.CENTER_VERTICAL);
            address.setSingleLine();
            address.setEllipsize(android.text.TextUtils.TruncateAt.END);
            address.setTextColor(Color.LTGRAY);
            address.setTextSize(12);
            address.setPadding(dp(10),0,0,0);
            info.addView(address,new LinearLayout.LayoutParams(0,-2,1));
            Button retry = button("Browser");
            retry.setOnClickListener(v->finish("browser"));
            retry.setContentDescription("Retry this search in a browser tab");
            info.addView(retry,-2,dp(44));
            Button paste = button("Paste lyrics");
            paste.setTextColor(ORANGE);
            paste.setBackgroundColor(DARK);
            paste.setOnClickListener(v->finish("paste"));
            info.addView(paste,-2,dp(44));
            root.addView(info);
            FrameLayout body=new FrameLayout(getActivity());
            root.addView(body,new LinearLayout.LayoutParams(-1,0,1));
            WebSettings settings=page.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowContentAccess(false);
            settings.setAllowFileAccess(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            page.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                    if (!request.isForMainFrame()) return false;
                    if (allowed(request.getUrl())) return false;
                    Toast.makeText(getActivity(),"This link is outside the song sources.",Toast.LENGTH_SHORT).show();
                    return true;
                }
                @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){
                    Uri uri=Uri.parse(url);
                    if (!allowed(uri)) { view.stopLoading(); return; }
                    address.setText(uri.getHost()+uri.getPath());
                }
                @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                    if(req.isForMainFrame()) address.setText("Page unavailable · try another source");
                }
            });
            body.addView(page);
            Button take=button("Import");
            take.setTextColor(DARK);
            take.setBackground(surface(ORANGE));
            take.setElevation(dp(6));
            take.setContentDescription("Import copied chart from clipboard");
            take.setOnClickListener(v->finish("import"));
            FrameLayout.LayoutParams floating = new FrameLayout.LayoutParams(dp(96),dp(52),Gravity.BOTTOM|Gravity.END);
            floating.setMargins(0,0,dp(14),dp(24));
            body.addView(take,floating);
            dialog.setOnKeyListener((d,key,e)->{
                if(key!=KeyEvent.KEYCODE_BACK) return false;
                if(e.getAction()==KeyEvent.ACTION_UP) back();
                return true;
            });
            dialog.setContentView(root);
            dialog.setOnDismissListener(d->{
                dialog=null;
                body.removeView(page);
                page.stopLoading();
                page.destroy();
                JSObject result=new JSObject();
                result.put("action",action);
                result.put("query",query.getText().toString());
                result.put("index",selected);
                call.resolve(result);
            });
            dialog.show();
            root.requestApplyInsets();
            search(selected);
        }
    }
}
