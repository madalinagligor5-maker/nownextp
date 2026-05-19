import React, { useState, useEffect, useMemo, useRef } from 'react';

const uid = () => 'id-' + Math.random().toString(36).slice(2, 11);
const MS_MIN = 60000, MS_HOUR = 3600000, MS_DAY = 86400000;

// ============ Persistență ============
const STORAGE_KEY = 'nownext-items-v1';

function loadItems() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed.map(i => ({
      ...i,
      startsAt: i.startsAt ? new Date(i.startsAt) : null,
      createdAt: i.createdAt ? new Date(i.createdAt) : null,
    }));
  } catch (e) {
    return null;
  }
}

function saveItems(items) {
  try {
    const serializable = items.map(i => ({
      ...i,
      startsAt: i.startsAt ? new Date(i.startsAt).toISOString() : null,
      createdAt: i.createdAt ? new Date(i.createdAt).toISOString() : null,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch (e) {
    console.warn('Eroare la salvare:', e);
  }
}

// ============ Notificări ============
async function ensureNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const res = await Notification.requestPermission();
  return res === 'granted';
}

function showNativeNotification(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [200, 100, 200],
      tag: 'nownext-reminder',
      renotify: true,
    });
  } catch (e) {
    // În unele browser-e nu merge fără service worker
    console.warn('Notification err:', e);
  }
}

const CATEGORIES = [
  { id: 'health',   label: 'Sănătate',  emoji: '💊', color: '#DC2626' },
  { id: 'work',     label: 'Serviciu',  emoji: '💼', color: '#2563EB' },
  { id: 'personal', label: 'Personal',  emoji: '👥', color: '#7C3AED' },
  { id: 'home',     label: 'Casă',      emoji: '🏠', color: '#16A34A' },
  { id: 'money',    label: 'Bani',      emoji: '💰', color: '#CA8A04' },
  { id: 'focus',    label: 'Focus',     emoji: '🎯', color: '#EA580C' },
  { id: 'learning', label: 'Studiu',    emoji: '📚', color: '#0D9488' },
  { id: 'other',    label: 'Altele',    emoji: '✨', color: '#6B7280' },
];
const catById = (id) => CATEGORIES.find(c => c.id === id) || CATEGORIES[7];

function parseNL(input, now = new Date()) {
  const original = input;
  const norm = (str) => str.toLowerCase()
    .replace(/ă/g, 'a').replace(/â/g, 'a').replace(/î/g, 'i')
    .replace(/ș/g, 's').replace(/ş/g, 's').replace(/ț/g, 't').replace(/ţ/g, 't');
  let s = ' ' + norm(input) + ' ';
  const r = { title: input, type: 'task', startsAt: null, recurrenceRule: null, location: null, category: 'other' };

  const catMap = {
    health: ['medicament','pastila','pastile','doctor','dentist','medic','vitamine','sala de sport','alergat','antrenament','farmacie','programare'],
    work:   ['sedinta','sedinte','meeting','intalnire','standup','review','deadline','email','raport','prezentare','interviu','client','sefu','sefa','colega','coleg'],
    personal:['mama','tata','sora','frate','prieten','prietena','partener','aniversare','cina','pranz','cafea'],
    home:   ['flori','plante','rufe','vase','curatenie','gunoi','cumparaturi','cumpara','lapte','paine','magazin'],
    money:  ['chirie','factura','plata','plati','impozit','banca','transfer','abonament'],
    focus:  ['focus','concentrare','scris','cod'],
    learning:['citit','carte','curs','invatat','studiu','exersat'],
  };
  outer: for (const [cat, words] of Object.entries(catMap)) {
    for (const w of words) if (s.includes(' ' + w) || s.includes(w + ' ')) { r.category = cat; break outer; }
  }

  const everyM = s.match(/\b(?:in fiecare|fiecare) (luni|marti|miercuri|joi|vineri|sambata|duminica|zi|saptamana|luna)\b/)
    || s.match(/\b(zilnic|saptamanal|lunar)\b/);
  if (everyM) {
    r.type = 'recurring';
    const day = everyM[1];
    const dayMap = { luni:'MO', marti:'TU', miercuri:'WE', joi:'TH', vineri:'FR', sambata:'SA', duminica:'SU' };
    if (day in dayMap) r.recurrenceRule = `FREQ=WEEKLY;BYDAY=${dayMap[day]}`;
    else if (day === 'zi' || day === 'zilnic') r.recurrenceRule = 'FREQ=DAILY';
    else if (day === 'saptamana' || day === 'saptamanal') r.recurrenceRule = 'FREQ=WEEKLY';
    else if (day === 'luna' || day === 'lunar') r.recurrenceRule = 'FREQ=MONTHLY';
    s = s.replace(everyM[0], ' ');
  }

  const ordM = s.match(/\bpe (?:data de )?(\d{1,2})\b/);
  if (ordM && !r.startsAt) {
    r.type = 'recurring';
    r.recurrenceRule = `FREQ=MONTHLY;BYMONTHDAY=${ordM[1]}`;
    s = s.replace(ordM[0], ' ');
  }

  const dayWords = {
    azi: 0, astazi: 0, diseara: 0, deseara: 0, maine: 1, poimaine: 2,
    luni: 1, marti: 2, miercuri: 3, joi: 4, vineri: 5, sambata: 6, duminica: 0,
  };
  let baseDate = null;
  let timeAlreadySet = false;
  for (const [w, val] of Object.entries(dayWords)) {
    const re = new RegExp(`\\b${w}\\b`);
    if (re.test(s)) {
      if (w === 'azi' || w === 'astazi') baseDate = new Date(now);
      else if (w === 'diseara' || w === 'deseara') { baseDate = new Date(now); baseDate.setHours(20, 0, 0, 0); timeAlreadySet = true; r.type = 'event'; }
      else if (w === 'maine') { baseDate = new Date(now); baseDate.setDate(baseDate.getDate() + 1); }
      else if (w === 'poimaine') { baseDate = new Date(now); baseDate.setDate(baseDate.getDate() + 2); }
      else {
        const diff = ((val - now.getDay()) + 7) % 7 || 7;
        baseDate = new Date(now); baseDate.setDate(baseDate.getDate() + diff);
      }
      s = s.replace(re, ' ');
      break;
    }
  }

  const timeM = s.match(/\b(?:la|ora) (\d{1,2})(?::(\d{2}))?\b/) || s.match(/\b(\d{1,2}):(\d{2})\b/);
  if (timeM) {
    let h = parseInt(timeM[1], 10);
    const m = timeM[2] ? parseInt(timeM[2], 10) : 0;
    if (!baseDate) {
      baseDate = new Date(now);
      const test = new Date(baseDate); test.setHours(h, m, 0, 0);
      if (test < now) baseDate.setDate(baseDate.getDate() + 1);
    }
    baseDate.setHours(h, m, 0, 0);
    r.type = 'event';
    s = s.replace(timeM[0], ' ');
  }

  if (baseDate && !timeM && !timeAlreadySet) { baseDate.setHours(9, 0, 0, 0); if (r.type !== 'recurring') r.type = 'task'; }
  r.startsAt = baseDate;

  const lcOrig = norm(original);
  for (const loc of ['birou', 'acasa', 'sala de conferinte', 'restaurant', 'cafenea', 'parc']) {
    if (lcOrig.includes(loc)) { r.location = loc.charAt(0).toUpperCase() + loc.slice(1); break; }
  }

  // Pentru titlu, plec de la textul original (cu diacritice) și scot cuvintele identificate
  let title = original;
  // Scot cuvintele temporale și de recurență (\b nu lucrează bine cu diacritice românești, folosesc spații/început/sfârșit)
  const stripWords = (str, words) => {
    for (const w of words) {
      const re = new RegExp(`(^|\\s)${w}(\\s|$)`, 'gi');
      str = str.replace(re, ' ');
    }
    return str;
  };
  title = stripWords(title, [
    'azi','astăzi','astazi','mâine','maine','poimâine','poimaine','diseară','diseara','deseară','deseara',
    'luni','marți','marti','miercuri','joi','vineri','sâmbătă','sambata','duminică','duminica',
    'zilnic','săptămânal','saptamanal','lunar',
    'în','in','fiecare','pe','la','ora','de','data',
  ]);
  // Scot numerele (oră, dată)
  title = title.replace(/\d{1,2}(:\d{2})?/g, '');
  if (r.location) {
    const locWords = r.location.split(/\s+/);
    title = stripWords(title, locWords.concat(['de']));
  }
  title = title.replace(/\s+/g, ' ').trim();
  r.title = title ? title.charAt(0).toUpperCase() + title.slice(1) : original;
  return r;
}

function relTime(date, now) {
  if (!date) return '';
  const diff = date.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const past = diff < 0;
  let s;
  if (abs < MS_MIN * 2) s = past ? 'acum un moment' : 'imediat';
  else if (abs < MS_HOUR) s = `${Math.round(abs / MS_MIN)} min`;
  else if (abs < MS_DAY) s = `${Math.round(abs / MS_HOUR)}h`;
  else if (abs < 7 * MS_DAY) s = `${Math.round(abs / MS_DAY)}z`;
  else s = date.toLocaleDateString('ro-RO', { month: 'short', day: 'numeric' });
  if (past && abs >= MS_MIN * 2) return 'acum ' + s;
  if (!past && abs >= MS_MIN * 2) return 'în ' + s;
  return s;
}
const fmtTime = (d) => d ? d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) : '';
const sameDay = (a, b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
const dayLabel = (d, now) => {
  if (sameDay(d, now)) return 'Astăzi';
  const t = new Date(now); t.setDate(t.getDate() + 1);
  if (sameDay(d, t)) return 'Mâine';
  return d.toLocaleDateString('ro-RO', { weekday: 'long', month: 'short', day: 'numeric' });
};

function seed(now) {
  const mk = (o) => ({ id: uid(), type: 'task', category: 'other', reminderProfile: 'standard', completed: false, snoozeCount: 0, createdAt: new Date(now), ...o });
  const t = (m) => new Date(now.getTime() + m * MS_MIN);
  return [
    mk({ title: 'Medicamente dimineața', type: 'recurring', category: 'health', startsAt: t(-20), recurrenceRule: 'FREQ=DAILY', reminderProfile: 'aggressive' }),
    mk({ title: 'Ședință de echipă', type: 'event', category: 'work', startsAt: t(25), durationMin: 15, location: 'Zoom' }),
    mk({ title: 'Sun-o pe mama', type: 'task', category: 'personal', startsAt: t(180) }),
    mk({ title: 'Dentist', type: 'event', category: 'health', startsAt: t(60*26), durationMin: 45, location: 'Dr. Popescu', reminderProfile: 'aggressive' }),
    mk({ title: 'Plată chirie', type: 'recurring', category: 'money', startsAt: t(60*48), recurrenceRule: 'FREQ=MONTHLY;BYMONTHDAY=1' }),
    mk({ title: 'Udat florile', type: 'recurring', category: 'home', startsAt: t(60*72), recurrenceRule: 'FREQ=WEEKLY', reminderProfile: 'gentle' }),
    mk({ title: 'Cercetat destinații vacanță', category: 'personal' }),
    mk({ title: 'Reparat ușa care scârțâie', category: 'home' }),
    mk({ title: 'Cartea recomandată de Andrei', category: 'learning' }),
  ];
}

const S = {
  frame: { width: '100%', maxWidth: 440, margin: '0 auto', height: '90vh', maxHeight: 900, position: 'relative', background: '#FAFAF7', borderRadius: 28, overflow: 'hidden', boxShadow: '0 20px 60px -20px rgba(0,0,0,0.2), 0 0 0 1px #E6E4DC', fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif', color: '#1A1A1A' },
  display: { fontFamily: 'Georgia, "Times New Roman", serif', letterSpacing: '-0.02em' },
  header: { position: 'absolute', top: 0, left: 0, right: 0, padding: '20px 24px 0', zIndex: 20 },
  main: { position: 'absolute', top: 88, left: 0, right: 0, bottom: 84, overflowY: 'auto', padding: '0 24px 20px' },
  nav: { position: 'absolute', bottom: 12, left: 12, right: 12, background: '#FFF', border: '1px solid #E6E4DC', borderRadius: 999, padding: 6, display: 'flex', zIndex: 20, boxShadow: '0 8px 24px -12px rgba(0,0,0,0.15)' },
  fab: { position: 'absolute', bottom: 92, right: 20, width: 60, height: 60, borderRadius: 30, background: '#1A1A1A', color: '#FAFAF7', border: 0, fontSize: 28, fontWeight: 300, boxShadow: '0 10px 30px -8px rgba(0,0,0,0.35)', cursor: 'pointer', zIndex: 30 },
  card: { background: '#FFF', border: '1px solid #E6E4DC', borderRadius: 20, padding: 20 },
  pill: { fontSize: 11, fontWeight: 700, letterSpacing: '0.15em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: 999 },
  btnDark: { background: '#1A1A1A', color: '#FAFAF7', border: 0, borderRadius: 999, padding: '12px 20px', fontWeight: 600, fontSize: 14, cursor: 'pointer' },
  btnLight: { background: '#F2F1EC', color: '#1A1A1A', border: 0, borderRadius: 999, padding: '10px 16px', fontWeight: 500, fontSize: 13, cursor: 'pointer' },
  overlay: { position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 50, display: 'flex', alignItems: 'flex-end' },
  sheet: { background: '#FFF', borderRadius: '24px 24px 0 0', padding: 20, width: '100%', maxHeight: '88%', overflowY: 'auto' },
};

export default function App() {
  const [now, setNow] = useState(new Date());
  const [offset, setOffset] = useState(0);
  const eNow = useMemo(() => new Date(now.getTime() + offset * MS_MIN), [now, offset]);
  // Încarcă din localStorage la pornire, sau folosește datele de demo
  const [items, setItems] = useState(() => loadItems() || seed(new Date()));
  const [tab, setTab] = useState('home');
  const [capture, setCapture] = useState(false);
  const [editing, setEditing] = useState(null);
  const [settings, setSettings] = useState(false);
  const [reminder, setReminder] = useState(null);
  const [toast, setToast] = useState(null);
  const [undo, setUndo] = useState(null);

  // Tick pentru actualizare timp
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(id); }, []);

  // Salvează automat când se schimbă items
  useEffect(() => { saveItems(items); }, [items]);

  // Cere permisiuni pentru notificări la prima încărcare
  useEffect(() => { ensureNotificationPermission(); }, []);

  const fired = useRef(new Set());
  useEffect(() => {
    const upcoming = items.filter(i => !i.completed && i.startsAt && i.startsAt > eNow).sort((a,b) => a.startsAt - b.startsAt);
    const next = upcoming[0];
    if (!next) return;
    const mins = (next.startsAt - eNow) / MS_MIN;
    const k = `${next.id}-15`;
    if (mins <= 15 && mins > 0 && !fired.current.has(k) && next.reminderProfile !== 'gentle') {
      fired.current.add(k);
      setReminder({ item: next });
      // Notificare nativă (apare ca pop-up pe telefon, chiar cu ecranul stins)
      showNativeNotification(
        `În ${Math.round(mins)} min: ${next.title}`,
        next.location ? `📍 ${next.location}` : 'Apasă pentru detalii'
      );
    }
  }, [eNow, items]);

  const showToast = (msg, undoFn) => {
    setToast(msg);
    if (undoFn) setUndo(() => undoFn);
    setTimeout(() => { setToast(null); setUndo(null); }, 4500);
  };

  const addItem = (p) => {
    const item = { id: uid(), type: p.type, title: p.title, category: p.category, startsAt: p.startsAt, location: p.location, recurrenceRule: p.recurrenceRule, reminderProfile: 'standard', completed: false, snoozeCount: 0, createdAt: new Date() };
    setItems(x => [...x, item]);
    const msg = p.startsAt ? `Adăugat: ${p.title} ${dayLabel(p.startsAt, eNow).toLowerCase()} la ${fmtTime(p.startsAt)}` : `Adăugat în inbox: ${p.title}`;
    showToast(msg, () => setItems(x => x.filter(i => i.id !== item.id)));
  };

  const update = (id, patch) => setItems(x => x.map(i => i.id === id ? { ...i, ...patch } : i));
  const complete = (id) => { const it = items.find(i => i.id === id); if (!it) return; update(id, { completed: true }); showToast(`Făcut: ${it.title}`, () => update(id, { completed: false })); };
  const del = (id) => { const it = items.find(i => i.id === id); if (!it) return; setItems(x => x.filter(i => i.id !== id)); showToast(`Șters: ${it.title}`, () => setItems(x => [...x, it])); };
  const snooze = (id, m) => {
    const it = items.find(i => i.id === id); if (!it) return;
    const newStart = new Date((it.startsAt || eNow).getTime() + m * MS_MIN);
    const cnt = (it.snoozeCount || 0) + 1;
    update(id, { startsAt: newStart, snoozeCount: cnt });
    fired.current.delete(`${id}-15`);
    setReminder(null);
    if (cnt >= 5) setTimeout(() => setEditing({ ...it, _ceiling: true }), 200);
    else showToast(`Amânat până la ${fmtTime(newStart)}`);
  };

  const scheduled = useMemo(() => items.filter(i => !i.completed && i.startsAt).sort((a,b) => a.startsAt - b.startsAt), [items]);
  const inbox = useMemo(() => items.filter(i => !i.completed && !i.startsAt).sort((a,b) => b.createdAt - a.createdAt), [items]);
  const nowItem = useMemo(() => scheduled.find(i => {
    const t = i.startsAt.getTime(); const dur = (i.durationMin || 30) * MS_MIN;
    return t <= eNow.getTime() && t + dur > eNow.getTime();
  }) || null, [scheduled, eNow]);
  const nextItems = useMemo(() => scheduled.filter(i => i.startsAt > eNow && i.id !== nowItem?.id).slice(0, 3), [scheduled, eNow, nowItem]);

  const greeting = useMemo(() => {
    const h = eNow.getHours();
    return h < 5 ? 'Noapte târziu' : h < 12 ? 'Bună dimineața' : h < 17 ? 'Bună ziua' : h < 21 ? 'Bună seara' : 'Noapte bună';
  }, [eNow]);
  const titles = { home: greeting, today: 'Astăzi', all: 'Următoarele', inbox: 'Idei (Inbox)' };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: '#F2F1EC' }}>
    <div style={S.frame}>
      <header style={S.header}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82' }}>
              {eNow.toLocaleDateString('ro-RO', { weekday: 'long', month: 'long', day: 'numeric' })}
            </div>
            <h1 style={{ ...S.display, fontSize: 28, margin: '4px 0 0' }}>{titles[tab]}</h1>
          </div>
          <button onClick={() => setSettings(true)} style={{ width: 40, height: 40, borderRadius: 20, background: '#F2F1EC', border: 0, cursor: 'pointer', fontSize: 18 }}>⚙</button>
        </div>
        {offset !== 0 && (
          <div style={{ marginTop: 10, fontSize: 11, padding: '4px 10px', background: '#F2F1EC', borderRadius: 999, display: 'inline-block', color: '#4B4B47' }}>
            Decalaj timp: +{offset}min · <span style={{ textDecoration: 'underline', cursor: 'pointer' }} onClick={() => setOffset(0)}>resetează</span>
          </div>
        )}
      </header>

      <main style={S.main}>
        {tab === 'home' && <HomeView now={eNow} nowItem={nowItem} nextItems={nextItems} all={scheduled} onTap={setEditing} onDone={complete} />}
        {tab === 'today' && <ListView title="Astăzi" items={scheduled.filter(i => sameDay(i.startsAt, eNow))} now={eNow} onTap={setEditing} onDone={complete} />}
        {tab === 'all' && <AllView items={scheduled} now={eNow} onTap={setEditing} onDone={complete} />}
        {tab === 'inbox' && <InboxView items={inbox} onTap={setEditing} />}
      </main>

      {!capture && !editing && !settings && !reminder && (
        <button style={S.fab} onClick={() => setCapture(true)}>+</button>
      )}

      <nav style={S.nav}>
        {[
          { id: 'home', label: 'Acum' },
          { id: 'today', label: 'Azi' },
          { id: 'all', label: 'Toate' },
          { id: 'inbox', label: 'Inbox' },
        ].map(t => {
          const active = tab === t.id;
          return (
            <button key={t.id} onClick={() => setTab(t.id)} style={{
              flex: 1, border: 0, background: active ? '#F2F1EC' : 'transparent',
              color: active ? '#1A1A1A' : '#8A8A82', fontWeight: 600, fontSize: 12,
              padding: '10px 0', borderRadius: 999, cursor: 'pointer', position: 'relative',
              textTransform: 'uppercase', letterSpacing: '0.05em',
            }}>
              {t.label}
              {t.id === 'inbox' && inbox.length > 0 && (
                <span style={{ position: 'absolute', top: 4, right: '25%', background: '#EA580C', color: '#FFF', fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 8 }}>{inbox.length}</span>
              )}
            </button>
          );
        })}
      </nav>

      {capture && <Capture now={eNow} onClose={() => setCapture(false)} onAdd={(p) => { addItem(p); setCapture(false); }} />}
      {editing && <Detail item={editing} now={eNow} onClose={() => setEditing(null)} onUpdate={(p) => update(editing.id, p)} onDone={() => { complete(editing.id); setEditing(null); }} onSnooze={(m) => snooze(editing.id, m)} onDel={() => { del(editing.id); setEditing(null); }} />}
      {settings && <Settings onClose={() => setSettings(false)} offset={offset} setOffset={setOffset} />}
      {reminder && <Reminder item={reminder.item} onDone={() => { complete(reminder.item.id); setReminder(null); }} onSnooze={(m) => snooze(reminder.item.id, m)} onClose={() => setReminder(null)} />}

      {toast && (
        <div style={{ position: 'absolute', bottom: 100, left: '50%', transform: 'translateX(-50%)', background: '#1A1A1A', color: '#FAFAF7', padding: '10px 16px', borderRadius: 999, fontSize: 13, fontWeight: 500, zIndex: 60, display: 'flex', alignItems: 'center', gap: 12, maxWidth: '85%', boxShadow: '0 10px 30px -10px rgba(0,0,0,0.4)' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{toast}</span>
          {undo && <button onClick={() => { undo(); setToast(null); setUndo(null); }} style={{ background: 'rgba(255,255,255,0.15)', border: 0, color: '#FAFAF7', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 999, cursor: 'pointer', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Anulează</button>}
        </div>
      )}
    </div>
    </div>
  );
}

function HomeView({ now, nowItem, nextItems, all, onTap, onDone }) {
  const nextItem = nextItems[0];
  const upcoming = all.find(i => i.startsAt > now);
  const calm = !nowItem && !nextItem
    ? (upcoming ? `Nimic urgent. Următorul ${relTime(upcoming.startsAt, now)}.` : 'Nimic programat. Frumos.')
    : null;

  return (
    <div>
      {nowItem ? <NowCard item={nowItem} now={now} onTap={() => onTap(nowItem)} onDone={() => onDone(nowItem.id)} />
        : nextItem ? <NextCard item={nextItem} now={now} onTap={() => onTap(nextItem)} />
        : <div style={{ ...S.card, textAlign: 'center', padding: '40px 24px' }}>
            <div style={{ ...S.display, fontSize: 22, marginBottom: 6 }}>{calm}</div>
            <div style={{ fontSize: 13, color: '#8A8A82' }}>Respiră.</div>
          </div>}

      {nextItems.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 10 }}>Urmează</div>
          {nextItems.map(i => <ItemRow key={i.id} item={i} now={now} onTap={() => onTap(i)} onDone={() => onDone(i.id)} />)}
        </div>
      )}
    </div>
  );
}

function NowCard({ item, now, onTap, onDone }) {
  const cat = catById(item.category);
  const endAt = new Date(item.startsAt.getTime() + (item.durationMin || 30) * MS_MIN);
  const pct = Math.min(100, Math.max(0, ((now - item.startsAt) / ((item.durationMin || 30) * MS_MIN)) * 100));
  return (
    <div style={{ ...S.card, borderLeft: `5px solid ${cat.color}`, position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span style={{ ...S.pill, background: cat.color, color: '#FFF' }}>Chiar acum</span>
        <span style={{ fontSize: 12, color: '#8A8A82', fontWeight: 500 }}>se termină la {fmtTime(endAt)}</span>
      </div>
      <h2 onClick={onTap} style={{ ...S.display, fontSize: 32, margin: '0 0 4px', cursor: 'pointer', lineHeight: 1.15 }}>{item.title}</h2>
      {item.location && <div style={{ fontSize: 13, color: '#4B4B47', marginTop: 4 }}>📍 {item.location}</div>}
      <div style={{ height: 4, background: '#E6E4DC', borderRadius: 2, overflow: 'hidden', marginTop: 16 }}>
        <div style={{ width: `${pct}%`, height: '100%', background: cat.color, transition: 'width 0.4s' }} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <button onClick={onDone} style={{ ...S.btnDark, flex: 1 }}>Marchează făcut</button>
        <button onClick={onTap} style={S.btnLight}>Detalii</button>
      </div>
    </div>
  );
}

function NextCard({ item, now, onTap }) {
  const cat = catById(item.category);
  const mins = (item.startsAt - now) / MS_MIN;
  const pct = Math.max(0, Math.min(100, (1 - mins / 60) * 100));
  const close = mins < 15;
  return (
    <div onClick={onTap} style={{ ...S.card, borderLeft: `5px solid ${cat.color}`, cursor: 'pointer' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82' }}>Urmează</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: close ? cat.color : '#4B4B47', fontVariantNumeric: 'tabular-nums' }}>{relTime(item.startsAt, now)}</span>
      </div>
      <h2 style={{ ...S.display, fontSize: 30, margin: '0 0 8px', lineHeight: 1.15 }}>{item.title}</h2>
      <div style={{ display: 'flex', gap: 12, fontSize: 13, color: '#4B4B47', flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 8, height: 8, background: cat.color, borderRadius: 4 }} /> {cat.label}
        </span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtTime(item.startsAt)}</span>
        {item.location && <span>· {item.location}</span>}
      </div>
      <div style={{ height: 4, background: '#E6E4DC', borderRadius: 2, overflow: 'hidden', marginTop: 16 }}>
        <div style={{ width: `${pct}%`, height: '100%', background: cat.color, transition: 'width 0.4s' }} />
      </div>
    </div>
  );
}

function ItemRow({ item, now, onTap, onDone }) {
  const cat = catById(item.category);
  const icon = item.type === 'recurring' ? '↻' : item.type === 'event' ? '📅' : '✓';
  return (
    <div onClick={onTap} style={{ ...S.card, padding: 14, borderLeft: `4px solid ${cat.color}`, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
      <button onClick={(e) => { e.stopPropagation(); onDone(); }} style={{ width: 26, height: 26, borderRadius: 13, border: `2px solid ${cat.color}`, background: 'transparent', cursor: 'pointer', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 16, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
        <div style={{ fontSize: 12, color: '#8A8A82', marginTop: 3, display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ color: cat.color }}>{icon}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{relTime(item.startsAt, now)}</span>
          {item.location && <span>· {item.location}</span>}
          {item.snoozeCount > 0 && <span style={{ background: '#F2F1EC', padding: '1px 5px', borderRadius: 4, fontWeight: 600 }}>z{item.snoozeCount}</span>}
        </div>
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#4B4B47', fontVariantNumeric: 'tabular-nums' }}>{fmtTime(item.startsAt)}</div>
    </div>
  );
}

function ListView({ items, now, onTap, onDone }) {
  if (items.length === 0) return (
    <div style={{ textAlign: 'center', paddingTop: 32 }}>
      <div style={{ ...S.display, fontSize: 22, marginBottom: 4 }}>Nimic programat.</div>
      <div style={{ fontSize: 13, color: '#8A8A82' }}>Bucură-te de liniște.</div>
    </div>
  );
  return <div>{items.map(i => {
    const past = i.startsAt < now && i.startsAt.getTime() + (i.durationMin || 30) * MS_MIN < now;
    return <div key={i.id} style={{ opacity: past ? 0.4 : 1 }}><ItemRow item={i} now={now} onTap={() => onTap(i)} onDone={() => onDone(i.id)} /></div>;
  })}</div>;
}

function AllView({ items, now, onTap, onDone }) {
  const [q, setQ] = useState('');
  const filtered = items.filter(i => !q || i.title.toLowerCase().includes(q.toLowerCase()));
  const groups = useMemo(() => {
    const m = new Map();
    filtered.forEach(i => {
      const k = new Date(i.startsAt.getFullYear(), i.startsAt.getMonth(), i.startsAt.getDate()).getTime();
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    });
    return [...m.entries()].sort((a,b) => a[0] - b[0]);
  }, [filtered]);
  return (
    <div>
      <div style={{ background: '#F2F1EC', borderRadius: 999, padding: '8px 14px', marginBottom: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
        <span style={{ color: '#8A8A82' }}>🔍</span>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Caută" style={{ flex: 1, background: 'transparent', border: 0, outline: 'none', fontSize: 14 }} />
      </div>
      {groups.length === 0 && <div style={{ textAlign: 'center', padding: '40px 0', color: '#8A8A82', fontSize: 13 }}>Nimic aici încă.</div>}
      {groups.map(([k, day]) => (
        <div key={k} style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 8, paddingLeft: 4 }}>{dayLabel(new Date(k), now)}</div>
          {day.map(i => <ItemRow key={i.id} item={i} now={now} onTap={() => onTap(i)} onDone={() => onDone(i.id)} />)}
        </div>
      ))}
    </div>
  );
}

function InboxView({ items, onTap }) {
  if (items.length === 0) return (
    <div style={{ textAlign: 'center', paddingTop: 32 }}>
      <div style={{ ...S.display, fontSize: 22, marginBottom: 4 }}>Nimic aici încă.</div>
      <div style={{ fontSize: 13, color: '#8A8A82' }}>Aruncă aici idei fără dată.</div>
    </div>
  );
  return (
    <div>
      <div style={{ fontSize: 12, color: '#8A8A82', marginBottom: 12, paddingLeft: 4 }}>Lucruri fără dată. Programează-le când ești gata.</div>
      {items.map(i => {
        const cat = catById(i.category);
        return (
          <div key={i.id} onClick={() => onTap(i)} style={{ ...S.card, padding: 14, borderLeft: `4px solid ${cat.color}`, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{i.title}</div>
              <div style={{ fontSize: 12, color: '#8A8A82', marginTop: 2 }}>{cat.emoji} {cat.label}</div>
            </div>
            <button onClick={(e) => { e.stopPropagation(); onTap(i); }} style={{ ...S.btnDark, padding: '6px 12px', fontSize: 12 }}>Programează</button>
          </div>
        );
      })}
    </div>
  );
}

function Capture({ now, onClose, onAdd }) {
  const [text, setText] = useState('');
  const ref = useRef();
  useEffect(() => { ref.current?.focus(); }, []);
  const parsed = useMemo(() => text.trim() ? parseNL(text, now) : null, [text, now]);

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.sheet} onClick={e => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: '#E6E4DC', borderRadius: 2, margin: '0 auto 12px' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82' }}>Adaugă rapid</span>
          <button onClick={onClose} style={S.btnLight}>Renunță</button>
        </div>
        <div style={{ background: '#F2F1EC', borderRadius: 16, padding: 14 }}>
          <textarea ref={ref} value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (parsed) onAdd(parsed); } }}
            placeholder='Ex: "mâine la 15 dentist" sau "în fiecare luni sun-o pe mama"'
            rows={2} style={{ width: '100%', background: 'transparent', border: 0, outline: 'none', fontSize: 15, resize: 'none', fontFamily: 'inherit', color: '#1A1A1A' }} />
        </div>
        {parsed && (
          <div style={{ ...S.card, marginTop: 14, padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 8 }}>Previzualizare</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span style={{ width: 8, height: 8, background: catById(parsed.category).color, borderRadius: 4 }} />
              <span style={{ fontWeight: 600, fontSize: 16 }}>{parsed.title}</span>
            </div>
            <div style={{ fontSize: 13, color: '#4B4B47' }}>
              {parsed.type === 'event' ? '📅 Eveniment' : parsed.type === 'recurring' ? '🔁 Recurent' : '✓ Sarcină'} · {catById(parsed.category).label}
            </div>
            {parsed.startsAt
              ? <div style={{ fontSize: 13, color: '#4B4B47', marginTop: 4 }}>{dayLabel(parsed.startsAt, now)} la {fmtTime(parsed.startsAt)}</div>
              : <div style={{ fontSize: 13, color: '#4B4B47', marginTop: 4 }}>Adăugat în inbox (fără dată)</div>}
            {parsed.recurrenceRule && <div style={{ fontSize: 12, color: '#8A8A82', marginTop: 2 }}>{prettyRR(parsed.recurrenceRule)}</div>}
            {parsed.location && <div style={{ fontSize: 13, color: '#4B4B47', marginTop: 4 }}>📍 {parsed.location}</div>}
          </div>
        )}
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 8 }}>Rapid</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {['Ia medicamente', 'Bea apă', 'Sună înapoi', 'Răspunde email'].map(t => (
              <button key={t} onClick={() => setText(t)} style={S.btnLight}>{t}</button>
            ))}
          </div>
        </div>
        <button onClick={() => parsed && onAdd(parsed)} disabled={!parsed} style={{ ...S.btnDark, width: '100%', marginTop: 18, padding: '14px', opacity: parsed ? 1 : 0.4 }}>Adaugă</button>
      </div>
    </div>
  );
}

function prettyRR(r) {
  if (!r) return '';
  if (r === 'FREQ=DAILY') return 'În fiecare zi';
  if (r === 'FREQ=WEEKLY') return 'În fiecare săptămână';
  if (r === 'FREQ=MONTHLY') return 'În fiecare lună';
  if (r.startsWith('FREQ=WEEKLY;BYDAY=')) {
    const map = { SU: 'duminică', MO: 'luni', TU: 'marți', WE: 'miercuri', TH: 'joi', FR: 'vineri', SA: 'sâmbătă' };
    return `În fiecare ${map[r.split('=').pop()] || ''}`;
  }
  if (r.startsWith('FREQ=MONTHLY;BYMONTHDAY=')) return `În fiecare lună, pe ${r.split('=').pop()}`;
  return r;
}

function Detail({ item, now, onClose, onUpdate, onDone, onSnooze, onDel }) {
  const cat = catById(item.category);
  const [profile, setProfile] = useState(item.reminderProfile || 'standard');
  useEffect(() => { onUpdate({ reminderProfile: profile }); }, [profile]);

  const snoozeOpts = [
    { l: '10 min', m: 10 }, { l: '30 min', m: 30 }, { l: '1h', m: 60 },
    { l: 'Diseară', m: minsToTonight(now) }, { l: 'Mâine', m: minsToTomorrow(now) },
  ];

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.sheet} onClick={e => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: '#E6E4DC', borderRadius: 2, margin: '0 auto 12px' }} />
        {item._ceiling && (
          <div style={{ background: '#F2F1EC', border: `1px solid ${cat.color}`, borderRadius: 16, padding: 14, marginBottom: 14 }}>
            <div style={{ ...S.display, fontSize: 18, marginBottom: 4 }}>Amânat de {item.snoozeCount} ori.</div>
            <div style={{ fontSize: 13, color: '#4B4B47' }}>Fără reproșuri. Vrei să-l reprogramezi serios, să-l împarți în bucăți mai mici, sau să-l lași baltă?</div>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span style={{ width: 10, height: 10, background: cat.color, borderRadius: 5 }} />
          <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82' }}>{cat.label}</span>
        </div>
        <h2 style={{ ...S.display, fontSize: 26, margin: '0 0 12px', lineHeight: 1.2 }}>{item.title}</h2>
        <div style={{ fontSize: 13, color: '#4B4B47', marginBottom: 14 }}>
          {item.startsAt && <div>🕐 {dayLabel(item.startsAt, now)} la {fmtTime(item.startsAt)}</div>}
          {item.location && <div style={{ marginTop: 4 }}>📍 {item.location}</div>}
          {item.recurrenceRule && <div style={{ marginTop: 4 }}>↻ {prettyRR(item.recurrenceRule)}</div>}
        </div>

        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 8 }}>Notificări</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6 }}>
            {[{ id: 'gentle', l: 'Blând', s: '15 min înainte' }, { id: 'standard', l: 'Standard', s: '1h + 15min' }, { id: 'aggressive', l: 'Agresiv', s: 'Multiple' }].map(p => {
              const a = profile === p.id;
              return (
                <button key={p.id} onClick={() => setProfile(p.id)} style={{ background: a ? '#1A1A1A' : '#F2F1EC', color: a ? '#FAFAF7' : '#1A1A1A', border: 0, borderRadius: 14, padding: 10, textAlign: 'left', cursor: 'pointer' }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{p.l}</div>
                  <div style={{ fontSize: 10, opacity: 0.7, marginTop: 2 }}>{p.s}</div>
                </button>
              );
            })}
          </div>
        </div>

        {item.startsAt ? (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 8 }}>Amână</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {snoozeOpts.map(s => <button key={s.l} onClick={() => { onSnooze(s.m); onClose(); }} style={S.btnLight}>{s.l}</button>)}
            </div>
          </div>
        ) : (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginBottom: 8 }}>Programează</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6 }}>
              <button onClick={() => { onUpdate({ startsAt: new Date(now.getTime() + 60 * MS_MIN) }); onClose(); }} style={S.btnLight}>Într-o oră</button>
              <button onClick={() => { const t = new Date(now); t.setHours(20,0,0,0); if (t < now) t.setDate(t.getDate()+1); onUpdate({ startsAt: t }); onClose(); }} style={S.btnLight}>Diseară</button>
              <button onClick={() => { const t = new Date(now); t.setDate(t.getDate()+1); t.setHours(9,0,0,0); onUpdate({ startsAt: t }); onClose(); }} style={S.btnLight}>Mâine</button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
          <button onClick={onDone} style={{ ...S.btnDark, flex: 1 }}>Marchează făcut</button>
          <button onClick={onDel} style={{ ...S.btnLight, color: '#DC2626' }}>Șterge</button>
        </div>
        <button onClick={onClose} style={{ background: 'transparent', border: 0, color: '#8A8A82', width: '100%', padding: '10px', marginTop: 4, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Închide</button>
      </div>
    </div>
  );
}

function minsToTonight(now) { const t = new Date(now); t.setHours(20,0,0,0); if (t < now) t.setDate(t.getDate()+1); return Math.round((t - now) / MS_MIN); }
function minsToTomorrow(now) { const t = new Date(now); t.setDate(t.getDate()+1); t.setHours(9,0,0,0); return Math.round((t - now) / MS_MIN); }

function Settings({ onClose, offset, setOffset }) {
  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.sheet} onClick={e => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: '#E6E4DC', borderRadius: 2, margin: '0 auto 12px' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 style={{ ...S.display, fontSize: 22, margin: 0 }}>Setări</h3>
          <button onClick={onClose} style={S.btnLight}>Gata</button>
        </div>
        <div style={{ fontSize: 13, color: '#4B4B47', padding: 14, background: '#F2F1EC', borderRadius: 16, lineHeight: 1.5 }}>
          Prototip funcțional <b>NowNext</b>. Captură, parsare în română, amânare cu plafon, notificări escaladante și toate cele patru vederi funcționează.
          Push real, service worker și geofencing au nevoie de un PWA deployat.
        </div>

        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#8A8A82', marginTop: 20, marginBottom: 8 }}>Călătorie în timp (demo)</div>
        <div style={{ background: '#F2F1EC', borderRadius: 16, padding: 14 }}>
          <div style={{ fontSize: 13, color: '#4B4B47', marginBottom: 10 }}>
            Sari înainte ca să vezi cum se schimbă Acum / Urmează. Decalaj curent: <b style={{ fontVariantNumeric: 'tabular-nums', color: '#1A1A1A' }}>{offset} min</b>.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
            {[10, 30, 60, 180].map(m => <button key={m} onClick={() => setOffset(offset + m)} style={{ background: '#FFF', border: '1px solid #E6E4DC', borderRadius: 999, padding: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>+{m < 60 ? `${m}m` : `${m/60}h`}</button>)}
          </div>
          <button onClick={() => setOffset(0)} style={{ ...S.btnDark, width: '100%', marginTop: 8, padding: 10 }}>Resetează la timp real</button>
        </div>
      </div>
    </div>
  );
}

function Reminder({ item, onDone, onSnooze, onClose }) {
  const cat = catById(item.category);
  return (
    <div style={{ ...S.overlay, background: 'rgba(0,0,0,0.55)' }}>
      <div style={{ ...S.sheet, borderTop: `4px solid ${cat.color}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <div style={{ width: 48, height: 48, background: cat.color, color: '#FFF', borderRadius: 14, display: 'grid', placeItems: 'center', fontSize: 22 }}>🔔</div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: cat.color }}>În 15 minute</div>
            <div style={{ fontSize: 12, color: '#8A8A82' }}>Notificare agresivă</div>
          </div>
        </div>
        <h2 style={{ ...S.display, fontSize: 26, margin: '0 0 4px', lineHeight: 1.2 }}>{item.title}</h2>
        {item.location && <div style={{ fontSize: 13, color: '#4B4B47' }}>📍 {item.location}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginTop: 18 }}>
          <button onClick={onDone} style={S.btnDark}>Făcut</button>
          <button onClick={() => onSnooze(10)} style={S.btnLight}>+10 min</button>
          <button onClick={() => onSnooze(60)} style={S.btnLight}>+1h</button>
        </div>
        <button onClick={onClose} style={{ background: 'transparent', border: 0, color: '#8A8A82', width: '100%', padding: 10, marginTop: 6, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Ignoră</button>
      </div>
    </div>
  );
}
