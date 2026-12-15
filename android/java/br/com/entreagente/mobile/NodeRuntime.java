package br.com.entreagente.mobile;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Log;
import java.io.*;
import java.nio.file.Files;
import java.util.UUID;

final class NodeRuntime {
    private static boolean started;
    private static volatile String failed;
    private static File ready;
    static String secret;
    private static native int start(String[] args);
    static synchronized void launch(Context context) {
        if (started) return;
        started = true;
        secret = UUID.randomUUID().toString() + UUID.randomUUID().toString();
        ready = new File(context.getCacheDir(), "porta-" + secret);
        new Thread(() -> {
            try {
                System.loadLibrary("c++_shared");
                System.loadLibrary("node");
                System.loadLibrary("entreagente");
                long version = context.getPackageManager().getPackageInfo(context.getPackageName(),0).lastUpdateTime;
                File app = new File(context.getCacheDir(),"aplicativo-" + version);
                File complete = new File(app, "pronto");
                if (!complete.exists()) {
                    copy(context.getAssets(), "runtime", app);
                    complete.createNewFile();
                }
                File data = new File(context.getFilesDir(),"condominios");
                if (!data.isDirectory() && !data.mkdirs()) throw new IOException("Pasta de dados indisponível.");
                String entry = new File(app,"start.js").getAbsolutePath();
                String[] args = {"node",entry,data.getAbsolutePath(),ready.getAbsolutePath(),secret};
                if ("x86_64".equals(System.getProperty("os.arch"))) {
                    // Carregar o teste de compatibilidade antes que o Node tente ler o start.js.
                    String bootstrap = new String(Files.readAllBytes(new File(app,"bootstrap.js").toPath()),"UTF-8");
                    args = new String[]{"node","-e",bootstrap,entry,data.getAbsolutePath(),ready.getAbsolutePath(),secret};
                }
                int code=start(args);
                File reason=new File(ready.getAbsolutePath()+".error");
                if(reason.isFile())Log.e("EntreAgente",new String(Files.readAllBytes(reason.toPath()),"UTF-8"));
                failed="O serviço local foi encerrado ("+code+").";
            } catch(Throwable error) {
                Log.e("EntreAgente","Inicialização local",error);
                failed="Não foi possível iniciar o aplicativo neste aparelho.";
            }
        },"entreagente-local").start();
    }
    private static void copy(AssetManager assets, String source, File target) throws IOException {
        String[] children=assets.list(source);
        if (children!=null && children.length>0) {
            if(!target.isDirectory() && !target.mkdirs()) throw new IOException("Falha ao preparar o aplicativo.");
            for(String child:children) copy(assets,source+"/"+child,new File(target,child));
        } else try(InputStream in=assets.open(source); OutputStream out=new FileOutputStream(target)){
            byte[] buf=new byte[32768];int n;
            while((n=in.read(buf))!=-1) out.write(buf,0,n);
        }
    }
    static String origin() {
        if(ready==null || !ready.exists())return null;
        try {
            int port=Integer.parseInt(new String(Files.readAllBytes(ready.toPath()),"UTF-8"));
            return port>0 && port<=65535?"http://127.0.0.1:"+port:null;
        }catch(Exception ignored){return null;}
    }
    static String error(){return failed;}
    private NodeRuntime(){}
}
