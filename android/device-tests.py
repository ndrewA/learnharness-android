"""Android UI test. Only the ARM Node process moves to the host via adb reverse."""
from pathlib import Path
import os, re, secrets, shutil, subprocess, time, zipfile
import xml.etree.ElementTree as ET

work = Path(os.environ["RUNNER_TEMP"])
app = "ai.learnharness.android"
port = "33281"
token = secrets.token_hex(32)


def adb(*args, timeout=30):
    return subprocess.check_output(["adb", *args], timeout=timeout).decode().strip()


def shell(*args):
    return adb("shell", *args)


def wait_node(label, predicate, seconds=60):
    deadline = time.monotonic() + seconds
    labels = []
    while time.monotonic() < deadline:
        time.sleep(1)
        if "dumped" not in shell("uiautomator", "dump", "/sdcard/ui.xml").lower():
            continue
        tree = ET.fromstring(shell("cat", "/sdcard/ui.xml"))
        labels = []
        for element in tree.iter("node"):
            node = element.attrib
            name = node["text"] or node["content-desc"]
            if name:
                labels.append(name[:85])
            if predicate(node, name):
                print("Verified", label, flush=True)
                return node
    print("Visible controls", labels[:60])
    raise RuntimeError(label)


def tap(node):
    x, y, right, bottom = map(int, re.findall(r"-?\d+", node["bounds"]))
    shell("input", "tap", str((x + right)//2), str((y + bottom)//2))


def paperclip():
    return wait_node("enabled paperclip", lambda n, t: t == "Attach files" and n["enabled"] == "true")


def picker():
    return wait_node("Android document picker", lambda n, t: "documentsui" in n["package"])


def test():
    adb("wait-for-device", timeout=180)
    for _ in range(120):
        if shell("getprop", "sys.boot_completed") == "1":
            break
        time.sleep(2)
    shell("input", "keyevent", "82")
    shell("wm", "size", "1080x2340")
    shell("wm", "density", "480")
    for setting in ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]:
        shell("settings", "put", "global", setting, "0")
    adb("reverse", "tcp:"+port, "tcp:"+port)
    adb("install", "-r", str(work/"ui/app/build/outputs/apk/debug/app-debug.apk"), timeout=120)
    name = "Lecture.pdf"
    remote = "/sdcard/Download/" + name
    sample = Path("tests/fixtures/sample-3page.pdf")
    adb("push", str(sample), remote)
    shell("am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file://"+remote)
    shell("am", "start", "-n", app+"/.MainActivity")
    time.sleep(12)
    pid = shell("pidof", app)
    assert pid.isdigit(), pid
    adb("forward", "tcp:9222", "localabstract:webview_devtools_remote_" + pid)
    sweep = subprocess.run(["node", "android/sweep.mjs"], timeout=300)
    if sweep.returncode:
        print("\n".join(line[:300] for line in shell("logcat", "-d", "-t", "1000").splitlines() if any(k in line for k in ["AndroidRuntime", "FATAL", "crash", "Finishing", "onBackInvoked", "WindowManager: WIN DEATH"]))[-2000:])
    shell("am", "force-stop", app)
    shell("am", "start", "-n", app+"/.MainActivity")
    tap(paperclip())
    picker()
    shell("input", "keyevent", "BACK")
    tap(paperclip())
    picker()
    try:
        doc = wait_node("recent PDF", lambda n, t: name in t, 12)
    except RuntimeError:
        tap(wait_node("drawer", lambda n,t: "roots" in t.lower() or "navigation" in t.lower() or n["resource-id"].endswith("hamburger")))
        tap(wait_node("Downloads", lambda n,t: t == "Downloads"))
        doc = wait_node("downloaded PDF", lambda n,t: name in t)
    tap(doc)
    wait_node("PDF in draft", lambda n,t: n["package"] == app and name in t)
    path = shell("run-as", app, "find", "files/profile/Attachments", "-name", name)
    assert re.fullmatch(r"files/profile/Attachments/[a-f0-9-]+/Lecture.pdf", path)
    result = subprocess.check_output(["adb", "exec-out", "run-as", app, "cat", path])
    assert result == sample.read_bytes()
    print("Verified byte-for-byte PDF copy")
    shell("settings", "put", "system", "accelerometer_rotation", "0")
    shell("settings", "put", "system", "user_rotation", "1")
    time.sleep(3)
    wait_node("PDF retained in landscape", lambda n,t: n["package"] == app and name in t)


    sweep.check_returncode()


with zipfile.ZipFile(work/"server.zip") as archive:
    archive.extractall(work/"server")
home = work/"profile"
home.mkdir()
shutil.copytree("tests/fixtures/golden-data",home/"data")
# Modify a disposable copy only. The production APK and signing job are independent.
shutil.copytree("android", work/"ui")
shutil.copyfile("package.json", work/"package.json")
source = work/"ui/app/src/main/java/ai/learnharness/android/RuntimeService.java"
line = 'new Thread(this::startRuntime, "learnharness-runtime").start();'
assert line in source.read_text()
source.write_text(source.read_text().replace(line, f'origin = "http://127.0.0.1:{port}"; token = "{token}"; ready = true;'))
activity = source.with_name("MainActivity.java")
activity.write_text(activity.read_text().replace("setWebContentsDebuggingEnabled(false)", "setWebContentsDebuggingEnabled(true)"))
for attempt in range(3):
    if subprocess.run(["./gradlew", "assembleDebug"], cwd=work/"ui").returncode == 0:
        break
    time.sleep(10)
else:
    raise RuntimeError("Gradle build failed")
env = dict(PATH=os.environ["PATH"], HOME=str(home), LH_AUTH_FILE=str(home/"auth.json"),
           LH_DATA_DIR=str(home/"data"), PORT=port, HOSTNAME="127.0.0.1",
           NEXT_TELEMETRY_DISABLED="1", LH_ANDROID_TOKEN=token, LH_ANDROID_VAULT="1")
proc = subprocess.Popen(["node", "entry.cjs"], cwd=work/"server", env=env, stdin=subprocess.PIPE)
try:
    proc.stdin.write(secrets.token_bytes(32))
    proc.stdin.close()
    test()
finally:
    proc.terminate()
    try: proc.wait(timeout=10)
    except subprocess.TimeoutExpired: proc.kill()
