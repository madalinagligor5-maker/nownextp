# NowNext — Calendar prietenos cu ADHD

PWA (Progressive Web App) construit cu React + Vite.
Instalabil pe Android și iPhone direct din browser.

## Cum o pun pe telefon (ghid complet)

### Pasul 1: Cont Vercel (1 min)

1. Mergi la **vercel.com**
2. Click "Sign Up"
3. Alege **"Continue with GitHub"** — folosește contul tău GitHub
4. Acceptă permisiunile

### Pasul 2: Pune codul pe GitHub (3 min)

**Opțiune A — cu interfața web GitHub (cel mai simplu):**

1. Mergi la **github.com**, click pe "+" → "New repository"
2. Nume: `nownext` (sau cum vrei)
3. Lasă-l **Public** (Vercel free merge cu repos publice)
4. **NU bifa** "Add a README" — vine deja unul
5. Click "Create repository"
6. Pe pagina următoare, click pe linkul **"uploading an existing file"**
7. **Trage TOATE fișierele din folderul `nownext-pwa`** (mai puțin `node_modules` dacă există) în zona de upload
8. Jos, "Commit changes"

**Opțiune B — cu Git din terminal (dacă știi):**
```bash
cd nownext-pwa
git init
git add .
git commit -m "initial"
git branch -M main
git remote add origin https://github.com/USER/nownext.git
git push -u origin main
```

### Pasul 3: Deploy pe Vercel (2 min)

1. Pe vercel.com, dashboard → click **"Add New..."** → **"Project"**
2. Vercel îți arată repos-urile tale GitHub
3. Lângă `nownext`, click **"Import"**
4. Vercel detectează că e Vite — **lasă toate setările default**
5. Click **"Deploy"**
6. Așteaptă ~1 min. Primești URL-ul: ceva de tip `nownext-USER.vercel.app`

### Pasul 4: Instalează pe telefon (1 min)

**Pe Android (Chrome):**
1. Deschide URL-ul în Chrome
2. Așteaptă să se încarce
3. Apare automat un banner "Add to home screen", sau:
4. Meniul Chrome (⋮) → **"Install app"** sau **"Add to home screen"**
5. Apare iconița pe ecranul principal — ca o aplicație normală

**Pe iPhone (Safari, iOS 16.4+):**
1. Deschide URL-ul în **Safari** (NU Chrome — pe iPhone trebuie Safari)
2. Buton Share (□↑ jos) → **"Add to Home Screen"**
3. Numește-o "NowNext" → "Add"
4. Apare iconița pe Home Screen — ca o aplicație normală

### Pasul 5: Permite notificările

La prima deschidere, telefonul te va întreba dacă permiți notificările.
**Permite** — fără asta nu primești remindere.

---

## Ce funcționează

- ✅ Captură rapidă cu limbaj natural ("mâine la 15 dentist")
- ✅ Toate cele 4 vederi: Acum / Azi / Toate / Inbox
- ✅ Categorii colorate (Sănătate, Serviciu, etc.)
- ✅ Notificări locale când app-ul e deschis sau recent închis
- ✅ Amânare cu plafon (5+ amânări = sugestie blândă)
- ✅ Datele se salvează între deschideri (localStorage)
- ✅ Funcționează offline după prima încărcare

## Ce NU funcționează (limitări PWA)

- ⚠️ Notificările push când app-ul e închis complet și telefonul nu a deschis app-ul de câteva zile
  — pentru asta ai nevoie de Firebase Cloud Messaging (setup extra)
- ⚠️ Geofencing (notificări când ajungi acasă/la birou)
- ⚠️ Acces la calendar nativ pentru sincronizare

## Update-uri

Când vrei să schimbi ceva în app:

1. Modifici codul local
2. Commit + push pe GitHub:
   ```bash
   git add .
   git commit -m "update"
   git push
   ```
3. Vercel detectează automat și face redeploy în ~30 sec
4. Reîmprospătezi pagina pe telefon — service workerul fetch-uiește versiunea nouă

## Dezvoltare locală

```bash
npm install
npm run dev
```

Deschide http://localhost:5173

## Build manual

```bash
npm run build
npm run preview
```

---

Probleme? Spune-mi exact ce mesaj/eroare apare.
