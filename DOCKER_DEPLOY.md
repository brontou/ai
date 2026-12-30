# دليل تشغيل الاستوديو عبر Docker على أي VPS / Host

هاد النسخة واجدة للرفع المباشر على أي سيرفر (Hetzner / Contabo / Hostinger VPS / Coolify / Dokploy / DigitalOcean...).
**أهم ميزة:** البيانات ديالك (كلمة سر الأدمن، الزبناء، روابط الواجهات، توكنات يوتوب، والفيديوهات) محفوظة داخل **Docker Volumes** دائمة باش **ما يتمسح والو** ملي تعاود تشغّل ولا تحدّث السيرفر.

---

## 1. المتطلبات
- Docker و Docker Compose مثبّتين على السيرفر.
- (اختياري) دومين مربوط بالـ IP ديال السيرفر باش تخدم HTTPS لـ Google OAuth.

---

## 2. الإعداد والتشغيل السريع

فك الضغط على الملف ثم دخل للمجلد:

```bash
unzip studio-docker.zip -d studio
cd studio
cp .env.example .env
```

عدّل ملف `.env` وعمّر القيم المهمة:

```bash
# ولّد مفاتيح عشوائية قوية بهاد الأمر:
# openssl rand -hex 32

SESSION_SECRET="ضع_مفتاح_عشوائي_64_حرف"
DATA_ENCRYPTION_KEY="ضع_مفتاح_عشوائي_64_حرف"
ADMIN_PASSWORD="كلمة_سر_قوية_للأدمن"

# رابط الموقع ديالك (بلا سلاش فالآخر)
APP_URL="https://yourdomain.com"
APP_BASE_URL="http://127.0.0.1:3000"

# مفاتيح الذكاء الاصطناعي (اختياري لكن مستحسن)
GEMINI_API_KEY="مفتاح_جيميني"

# Google OAuth للزبناء (تقدر تعمّرهم من .env أو من تبويب الإعدادات داخل اللوحة)
GOOGLE_OAUTH_CLIENT_ID=""
GOOGLE_OAUTH_CLIENT_SECRET=""
GOOGLE_OAUTH_REDIRECT_URI="https://yourdomain.com/api/oauth/callback"
```

ثم شغّل الاستوديو:

```bash
docker compose up -d --build
```

باش تشوف السجل وتأكد أن كلشي خدام:

```bash
docker compose logs -f
curl -I http://localhost:3000/
```

---

## 3. شنو كاين داخل Container؟
كل الأدوات مثبّتة وجاهزة باش ما يطلع لك حتى خطأ `ENOENT`:
- **Node.js 22** (نسخة Next.js standalone)
- **FFmpeg & FFprobe** (تقطيع وتحويل 9:16)
- **Python 3**
- **yt-dlp** (النسخة المستقلة Linux)
- **curl** + **OpenSSL** + **tini**
- **SQLite Persistent Volume** (`/app/db/custom.db`)
- **Storage Persistent Volume** (`/app/storage`)

---

## 4. كيفاش تحصل على الرابط السري للاستوديو أول مرة؟
1. شغّل الكونتينر ودخل للرابط `/go-studio` ولا شوف إعداد `STUDIO_SECRET_PATH` إلا كنتي حاطو فـ `.env`.
2. إذا حطيتي `STUDIO_SECRET_PATH="my-secret-slug-123456"` فـ `.env`، الاستوديو كيكون متاح على:
   `https://yourdomain.com/v/my-secret-slug-123456`
3. Google Cloud Console: زيد Redirect URI:
   `https://yourdomain.com/api/oauth/callback`

---

## 5. استرجاع إعداداتك السابقة (`backup-db/custom.db`)

كل الإعدادات لي كنتي حافظ فواجهة الاستوديو (قنوات YouTube، Romance، Wild، Filebase، Telegram، وإعدادات OAuth) كاينة داخل **`backup-db/custom.db`** (ماشي فـ `.env`). باش تدخلها للـ Volume الدائم ديال Docker بعد التشغيل:

```bash
docker compose cp ./backup-db/custom.db studio:/app/db/custom.db
docker compose restart studio
```

## 6. نسخ احتياطي للبيانات (Backup)

```bash
docker compose cp studio:/app/db/custom.db ./backup-custom-$(date +%F).db
```

ولإيقاف أو تحديث الخدمة (البيانات ما كتضيعش):

```bash
docker compose down
docker compose up -d --build
```

**تحذير مهم:** حيث هاد النسخة فيها **`backup-db/custom.db`** (إعداداتك وتوكناتك المحفوظة)، **خلي ملف `studio-docker.zip` خاص بك بوحدك** وما ترفعوش لـ GitHub عمومي وما تصيفطوش لشي حد. (الـ `.dockerignore` كيحمي الصورة ديال Docker باش ما يتخبّى فيها حتى سر.)

