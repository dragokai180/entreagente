package br.com.entreagente.mobile;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.text.InputType;
import android.webkit.*;
import android.widget.*;

public class MainActivity extends Activity {
    private final Handler handler=new Handler(Looper.getMainLooper());
    private WebView web;
    private TextView progress;
    private String local, remote;
    private ValueCallback<Uri[]> fileCallback;
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.rgb(23,61,145));
        getWindow().setNavigationBarColor(Color.rgb(23,61,145));
        progress=new TextView(this);progress.setGravity(android.view.Gravity.CENTER);
        progress.setTextSize(20);progress.setText("Abrindo EntreAgente…");setContentView(progress);
        NodeRuntime.launch(getApplicationContext());awaitLocal();
    }
    private void awaitLocal() {
        if(isFinishing() || isDestroyed())return;
        local=NodeRuntime.origin();
        if(local!=null){openApp();return;}
        if(NodeRuntime.error()!=null){progress.setText(NodeRuntime.error());return;}
        handler.postDelayed(this::awaitLocal,150);
    }
    private void openApp() {
        web=new WebView(this);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString()+" EntreAgenteAndroid/1");
        CookieManager cookies=CookieManager.getInstance();cookies.setAcceptCookie(true);cookies.setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                Uri uri=req.getUrl();String value=uri.toString();
                if(value.equals("entreagente://servidor")){serverDialog();return true;}
                if(isUnder(value,local)||remote!=null&&isUnder(value,remote))return false;
                if(req.hasGesture() && ("https".equals(uri.getScheme())||"mailto".equals(uri.getScheme())||"tel".equals(uri.getScheme()))){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(ActivityNotFoundException ignored){}
                }
                return true;
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest req,WebResourceError error){
                if(req.isForMainFrame()&&remote!=null) new AlertDialog.Builder(MainActivity.this).setMessage("Não foi possível acessar o servidor do condomínio.").setPositiveButton("Voltar ao aparelho",(d,w)->openLocal()).setNegativeButton("Tentar novamente",(d,w)->web.reload()).show();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=cb;
                try{startActivityForResult(params.createIntent(),41);return true;}
                catch(ActivityNotFoundException error){fileCallback=null;return false;}
            }
        });
        setContentView(web);
        web.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;});
        cookies.setCookie(local,"ea_device="+NodeRuntime.secret+"; Path=/; HttpOnly; SameSite=Strict",ok->openLocal());
    }
    private static boolean isUnder(String url,String origin){return url.equals(origin)||url.startsWith(origin+"/");}
    private void openLocal(){remote=null;web.loadUrl(local+"/ambientes");}
    private void serverDialog(){
        EditText address=new EditText(this);address.setSingleLine();address.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        address.setHint("https://condominio.exemplo.br");address.setText(getPreferences(0).getString("servidor",""));
        AlertDialog dlg=new AlertDialog.Builder(this).setTitle("Servidor do condomínio").setMessage("Use o endereço HTTPS da instalação compartilhada do EntreAgente.").setView(address).setNegativeButton("Cancelar",null).setPositiveButton("Conectar",null).create();
        dlg.setOnShowListener(ignored->dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            try{
                java.net.URI uri=new java.net.URI(address.getText().toString().trim());
                if(!"https".equalsIgnoreCase(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null||uri.getQuery()!=null||uri.getFragment()!=null||!(uri.getPath().isEmpty()||uri.getPath().equals("/")))throw new IllegalArgumentException();
                remote="https://"+uri.getRawAuthority();getPreferences(0).edit().putString("servidor",remote).apply();dlg.dismiss();web.loadUrl(remote+"/ambientes");
            }catch(Exception invalid){address.setError("Informe o endereço HTTPS do servidor.");}
        }));dlg.show();
    }
    @Override public void onBackPressed(){
        if(web==null){super.onBackPressed();return;}
        if(remote!=null && (web.getUrl()==null || web.getUrl().equals(remote+"/ambientes"))){openLocal();return;}
        if(web.getUrl()!=null && web.getUrl().equals(local+"/ambientes")){super.onBackPressed();return;}
        if(web.canGoBack())web.goBack();else openLocal();
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==41 && fileCallback!=null){fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));fileCallback=null;}
    }
    @Override protected void onDestroy(){handler.removeCallbacksAndMessages(null);if(web!=null)web.destroy();super.onDestroy();}
}
