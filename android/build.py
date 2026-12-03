"""Gera o APK usando JDK 17+, Python 3.10+ e ferramentas oficiais do Android SDK."""
import argparse
import base64
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android"
DEFAULT_CACHE = Path.home() / ".cache" / "entreagente-android"
NODE_URL = "https://registry.npmjs.org/nodejs-mobile-react-native/-/nodejs-mobile-react-native-18.20.4.tgz"
SQL_URL = "https://registry.npmjs.org/sql.js/-/sql.js-1.13.0.tgz"
NODE_HASH = "Lba5nYNwEbw+K9WQnxcyY/9Beagw+NIVbyrCU6burCJZ1p1iKxSXTp5rctgvRxzQb4ARY0r9Uy1k7Dseb1FhVw=="
SQL_HASH = "RJbVP1HRDlUUXahJ7VMTcu9Rm1Nzw+EBpoPr94vnbD4LwR715F3CcxE2G2k45PewcaZ57pjetYa+LoSJLAASgA=="
ABIS = {"arm64-v8a": ("aarch64-linux-android","aarch64-linux-android"), "armeabi-v7a": ("armv7a-linux-androideabi","arm-linux-androideabi"), "x86_64": ("x86_64-linux-android","x86_64-linux-android")}

def run(*args, env=None):
    subprocess.run([str(a) for a in args], check=True, env=env)

def asset(cache, name, url, algorithm, expected):
    path = cache / name
    if not path.is_file():
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as temp:
            with urllib.request.urlopen(url, timeout=180) as response:
                shutil.copyfileobj(response,temp)
        os.replace(temp.name,path)
    digest=hashlib.new(algorithm)
    with path.open("rb") as source:
        for chunk in iter(lambda:source.read(1024*1024),b""):
            digest.update(chunk)
    if digest.digest()!=expected:
        raise ValueError("Verificação falhou. Remova o arquivo do cache e tente novamente: "+str(path))
    return path

def extract(archive, name, destination):
    destination.parent.mkdir(parents=True,exist_ok=True)
    with archive.extractfile(name) as src,destination.open("wb") as dst:
        shutil.copyfileobj(src,dst)

def build(work, output, sdk, cache):
    cache.mkdir(parents=True,exist_ok=True)
    tools=sdk/"build-tools"/"35.0.0"
    platform=sdk/"platforms"/"android-35"/"android.jar"
    ndk=sdk/"ndk"/"27.2.12479018"
    host=next((p for p in (ndk/"toolchains"/"llvm"/"prebuilt").iterdir() if p.is_dir()),None)
    win=os.name=="nt"
    def binary(name):
        ext=".bat" if win and name in ("d8","apksigner") else ".exe" if win else ""
        return tools/(name+ext)
    java=shutil.which("java")
    keytool=shutil.which("keytool")
    if not java or not keytool or not platform.is_file() or not host:
        raise RuntimeError("Instale o JDK e os componentes do Android SDK indicados no README.")
    node=asset(cache,"node-mobile.tgz",NODE_URL,"sha512",base64.b64decode(NODE_HASH))
    sql=asset(cache,"sqljs.tgz",SQL_URL,"sha512",base64.b64decode(SQL_HASH))
    node_license=asset(cache,"node-license.txt","https://raw.githubusercontent.com/nodejs-mobile/nodejs-mobile/v18.20.4/LICENSE","sha256",
        bytes.fromhex("66233b87054d6bca9b0c2f23b027bb2caf1ebd961a6f981616d098dade33af34"))
    runtime=work/"assets"/"runtime"
    notices=work/"assets"/"licenses"
    runtime.mkdir(parents=True);notices.mkdir(parents=True)
    # Somente fontes e recursos distribuíveis. Bancos, sessões e chaves ficam na instalação.
    for f in ("ambientes.html","entreagente_mockup.html","feed.css","condo.css","environment.css",
              "server.js","application.js","auth.js","communities.js","community-feed.js","community-referrals.js",
              "social-api.js","social-model.js","social-dialogs.js","public-profile.js","http-json.js","image-format.js",
              "condo-activities.js","condo-bookings.js","condo-chat.js","condo-data.js","condo-pool.js","condo-portaria.js",
              "activity-ui.js","booking-ui.js","chat-ui.js","condo-ui.js","desk-ui.js","pool-ui.js","sample-data.js","environment.js"):
        shutil.copyfile(ROOT/f,runtime/f)
    shutil.copytree(ROOT/"mobile",runtime/"mobile")
    for f in (ANDROID/"runtime").glob("*.js"):shutil.copyfile(f,runtime/f.name)
    shutil.copyfile(node_license,notices/"Node-LICENSE.txt")
    shutil.copyfile(host/"sysroot"/"NOTICE",notices/"Android-NDK-NOTICE.txt")
    with tarfile.open(sql) as archive:
        extract(archive,"package/dist/sql-asm.js",runtime/"sql-asm.js")
        extract(archive,"package/LICENSE",notices/"sql-js-LICENSE.txt")
    with tarfile.open(node) as archive:
        extract(archive,"package/LICENSE",notices/"nodejs-mobile-LICENSE.txt")
        for abi,(target,libdir) in ABIS.items():
            lib=work/"lib"/abi
            extract(archive,"package/android/libnode/bin/"+abi+"/libnode.so",lib/"libnode.so")
            shutil.copyfile(host/"sysroot"/"usr"/"lib"/libdir/"libc++_shared.so",lib/"libc++_shared.so")
            run(host/"bin"/("clang++.exe" if win else "clang++"),"--target="+target+"26","-shared","-fPIC","-Os","-fvisibility=hidden",
                "-Wl,-z,max-page-size=16384","-Wl,-soname,libentreagente.so",ANDROID/"native"/"bridge.cpp","-L"+str(lib),
                "-lnode","-o",lib/"libentreagente.so")
    res=work/"res"
    shutil.copytree(ANDROID/"res",res)
    (res/"drawable-nodpi").mkdir()
    shutil.copyfile(ROOT/"mobile"/"icon-192.png",res/"drawable-nodpi"/"entreagente.png")
    resources=work/"resources.zip"
    apk=work/"app-unsigned.apk"
    run(binary("aapt2"),"compile","--dir",res,"-o",resources)
    run(binary("aapt2"),"link","-I",platform,"--manifest",ANDROID/"AndroidManifest.xml","-A",work/"assets","-o",apk,resources)
    classes=work/"classes";classes.mkdir()
    run(java,"-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-encoding","UTF-8","-cp",platform,"-d",classes,*sorted((ANDROID/"java").rglob("*.java")))
    jar=work/"classes.jar"
    with zipfile.ZipFile(jar,"w") as z:
        for f in classes.rglob("*.class"):z.write(f,f.relative_to(classes).as_posix())
    dex=work/"dex";dex.mkdir()
    run(binary("d8"),"--min-api","26","--lib",platform,"--output",dex,jar)
    with zipfile.ZipFile(apk,"a",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        z.write(dex/"classes.dex","classes.dex")
        for f in (work/"lib").rglob("*.so"):z.write(f,f.relative_to(work).as_posix())
    aligned=work/"app-aligned.apk"
    run(binary("zipalign"),"-f","4",apk,aligned)
    env=os.environ.copy()
    custom=env.get("EA_ANDROID_KEYSTORE")
    key=Path(custom) if custom else Path.home()/".android"/"entreagente-teste.p12"
    if custom and not env.get("EA_ANDROID_KEY_PASSWORD"):
        raise RuntimeError("Defina EA_ANDROID_KEY_PASSWORD para a chave da equipe.")
    if not custom:
        env["EA_ANDROID_KEY_PASSWORD"]="android"
        if not key.is_file():
            key.parent.mkdir(parents=True,exist_ok=True)
            run(keytool,"-genkeypair","-keystore",key,"-alias","entreagente","-keyalg","RSA","-keysize","3072","-validity","7300",
                "-storetype","PKCS12","-storepass:env","EA_ANDROID_KEY_PASSWORD","-dname","CN=EntreAgente Teste",env=env)
    output.parent.mkdir(parents=True,exist_ok=True)
    run(binary("apksigner"),"sign","--ks",key,"--ks-pass","env:EA_ANDROID_KEY_PASSWORD","--v4-signing-enabled","false","--out",output,aligned,env=env)
    run(binary("apksigner"),"verify","--verbose",output)
    print("APK:",output,flush=True)

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--sdk",default=os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT"))
    parser.add_argument("--cache",type=Path,default=DEFAULT_CACHE)
    parser.add_argument("--output",type=Path,default=ROOT/"android"/"build"/"EntreAgente.apk")
    opts=parser.parse_args()
    if not opts.sdk:parser.error("Informe --sdk ou defina ANDROID_HOME.")
    with tempfile.TemporaryDirectory(prefix="entreagente-android-") as tmp:
        build(Path(tmp),opts.output.resolve(),Path(opts.sdk).resolve(),opts.cache.resolve())
