"""Prepares the generated Android project: INTERNET permission, app name, and release signing from environment variables.
Fails loudly if a patch does not apply, so a Flutter template change can never produce a debug-signed release by accident."""
import pathlib, re, sys

root = pathlib.Path('android/app')

# 1. Manifest: INTERNET permission + app label
m = root / 'src/main/AndroidManifest.xml'
t = m.read_text()
if 'android.permission.INTERNET' not in t:
    t = t.replace('<application', '<uses-permission android:name="android.permission.INTERNET"/>\n    <application', 1)
t, n = re.subn(r'android:label="[^"]*"', 'android:label="Dua Inventory"', t, count=1)
assert n == 1, 'manifest label not found'
m.write_text(t)

# 2. Release signing (Kotlin DSL or Groovy)
kts, groovy = root / 'build.gradle.kts', root / 'build.gradle'
if kts.exists():
    f = kts
    block = '''    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("DUA_KEYSTORE_PATH"))
            storePassword = System.getenv("DUA_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("DUA_KEY_ALIAS")
            keyPassword = System.getenv("DUA_KEY_PASSWORD")
        }
    }
'''
    old_cfg, new_cfg = 'signingConfigs.getByName("debug")', 'signingConfigs.getByName("release")'
else:
    f = groovy
    block = '''    signingConfigs {
        release {
            storeFile file(System.getenv("DUA_KEYSTORE_PATH"))
            storePassword System.getenv("DUA_KEYSTORE_PASSWORD")
            keyAlias System.getenv("DUA_KEY_ALIAS")
            keyPassword System.getenv("DUA_KEY_PASSWORD")
        }
    }
'''
    old_cfg, new_cfg = 'signingConfigs.debug', 'signingConfigs.release'
g = f.read_text()
assert old_cfg in g, f'{old_cfg} not found in {f.name}: the Flutter template changed'
g = g.replace(old_cfg, new_cfg)
assert re.search(r'^\s*buildTypes\s*\{', g, re.M), 'buildTypes block not found'
g = re.sub(r'^(\s*buildTypes\s*\{)', block + r'\1', g, count=1, flags=re.M)
f.write_text(g)
print('patched', f.name)
