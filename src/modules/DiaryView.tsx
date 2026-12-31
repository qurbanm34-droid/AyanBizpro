import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Download, Mic, MicOff, Camera, Printer, Trash2, CheckCircle2, Link2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

function extractDiaryAmount(text: string): number {
  const m = text.match(/(?:amount|rs\.?|pkr|₨)?\s*[:=]?\s*(-?\d[\d,]*(?:\.\d+)?)/i);
  if (!m) return 0;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? Math.abs(n) : 0;
}

export const DiaryView: React.FC = () => {
  const {data, activeBusiness, upsertDiaryNote, softDelete, notify, settings, permissions, navFocus, navigateTo, clearNavFocus} = useERP();
  const lang = settings.language;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [date, setDate] = useState(todayIso());
  const [linkedPartyId, setLinkedPartyId] = useState('');
  const [reminderDate, setReminderDate] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [listening, setListening] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');
  const recRef = useRef<{stop: () => void} | null>(null);

  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.date) {
      setDate(navFocus.date);
      setSearch(navFocus.date);
    }
    if (navFocus.partyId) {
      setLinkedPartyId(navFocus.partyId);
    }
    if (navFocus.search) {
      setSearch(navFocus.search);
    }
    clearNavFocus();
  }, [navFocus, clearNavFocus]);

  const sortedDiary = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? data.diary.filter((n) => `${n.date} ${n.title} ${n.body} ${n.voiceTranscript || ''}`.toLowerCase().includes(q))
      : data.diary;
    return sortItems(list, sortBy, {
      date: (n) => n.date,
      amount: (n) => extractDiaryAmount(`${n.title} ${n.body}`),
      name: (n) => n.title || n.body,
    });
  }, [data.diary, search, sortBy]);

  const findMentionedParty = (text: string) => {
    const lower = text.toLowerCase();
    return data.parties.find((p) => p.name.trim().length >= 3 && lower.includes(p.name.trim().toLowerCase())) || null;
  };

  const toggleVoice = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: {results: ArrayLike<{0: {transcript: string}}>}) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: {results: ArrayLike<{0: {transcript: string}}>}) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      notify('Voice dictation is not supported in this browser.', 'error');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += `${ev.results[i][0].transcript} `;
      }
      setVoiceTranscript(text.trim());
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  const handlePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoDataUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (!title.trim() && !body.trim() && !voiceTranscript.trim()) {
      return notify('Enter a note or voice transcript', 'error');
    }
    const linkedParty = data.parties.find((p) => p.id === linkedPartyId);
    const finalTitle = linkedParty && !title.toLowerCase().includes(linkedParty.name.toLowerCase())
      ? `${title.trim() || `Note ${date}`} — ${linkedParty.name}`
      : title.trim() || `Note ${date}`;
    upsertDiaryNote({
      date,
      title: finalTitle,
      body,
      voiceTranscript: voiceTranscript || undefined,
      photoDataUrl,
      reminderDate: reminderDate || undefined,
      completed: false,
    });
    setTitle('');
    setBody('');
    setLinkedPartyId('');
    setVoiceTranscript('');
    setPhotoDataUrl(undefined);
    setReminderDate('');
  };

  return (
    <div className="space-y-4">
      <div className="no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={lang === 'ur' ? 'ڈائری عنوان / یاد دہانی' : 'Diary Title / Reminder'} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder={lang === 'ur' ? 'روزمرہ کاروباری نوٹس، وعدے، تفصیلات...' : 'Daily business notes, supplier promises, check details...'} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        {voiceTranscript && (
          <p className="text-xs bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 p-2.5 rounded-lg">
            {lang === 'ur' ? 'آواز نوٹ' : 'Voice note'}: {voiceTranscript}
          </p>
        )}
        {photoDataUrl && (
          <img src={photoDataUrl} alt={lang === 'ur' ? 'منسلک تصویر' : 'Receipt attachment'} className="h-28 w-auto rounded-lg border border-slate-200 object-cover" />
        )}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={toggleVoice} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium border ${listening ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-300 dark:border-slate-700'}`}>
              {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {listening ? (lang === 'ur' ? 'آواز بند کریں' : 'Stop Voice') : (lang === 'ur' ? 'آواز نوٹ' : 'Voice Note')}
            </button>
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium">
              <Camera className="w-3.5 h-3.5" /> {lang === 'ur' ? 'تصویر منسلک کریں' : 'Attach Photo'}
              <input type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
            </label>
            <input type="date" value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} title={lang === 'ur' ? 'یاد دہانی کی تاریخ' : 'Reminder Date'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs" />
            <select
              value={linkedPartyId}
              onChange={(e) => setLinkedPartyId(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="">{lang === 'ur' ? 'کھاتہ دار لنک کریں (اختیاری)' : 'Link Account (optional)'}</option>
              {data.parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({lang === 'ur' ? (p.kind === 'customer' ? 'گاہک' : 'سپلائر') : p.kind})
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={handleSave} className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white">
            {lang === 'ur' ? 'محفوظ کریں' : 'Save Entry'}
          </button>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">
          {lang === 'ur' ? `ڈائری اندراجات (${sortedDiary.length}/${data.diary.length})` : `Diary Notes (${sortedDiary.length}/${data.diary.length})`}
        </span>
        <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
          <SortBar
            value={sortBy}
            onChange={setSortBy}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={lang === 'ur' ? 'نوٹ، کھاتہ دار یا تاریخ تلاش کریں...' : 'Search note, account, date...'}
            lang={lang}
            labels={{
              amountDesc: lang === 'ur' ? 'بڑی رقم پہلے' : 'Highest Amount',
              amountAsc: lang === 'ur' ? 'چھوٹی رقم پہلے' : 'Lowest Amount',
            }}
          />
          {permissions.canExportData && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(`${activeBusiness.name}_Diary_${todayIso()}.xlsx`, [
                    {
                      name: 'Diary',
                      rows: sortedDiary.map((n) => ({
                        Date: n.date,
                        Title: n.title,
                        Note: n.body,
                        Voice: n.voiceTranscript || '',
                        Reminder: n.reminderDate || '',
                        Done: n.completed ? 'Yes' : 'No',
                        User: n.actor || '',
                        Device: n.deviceName || '',
                      })),
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> {lang === 'ur' ? 'ایکسل' : 'Excel'}
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(`${activeBusiness.name}_Diary_${todayIso()}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="print-sheet">
        <PrintBrandHeader
          business={activeBusiness}
          title={lang === 'ur' ? 'کاروباری ڈائری' : 'Business Diary'}
          subtitle={`${sortedDiary.length} ${lang === 'ur' ? 'اندراجات' : 'entries'}`}
          lang={lang}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {sortedDiary.length === 0 ? (
          <p className="col-span-full py-10 text-center text-sm text-slate-400">
            {data.diary.length === 0
              ? (lang === 'ur' ? 'ابھی کوئی ڈائری نوٹ موجود نہیں۔' : 'No diary notes yet.')
              : (lang === 'ur' ? 'کوئی مماثل ڈائری نوٹ نہیں ملا۔' : 'No matching diary notes.')}
          </p>
        ) : (
          sortedDiary.map((n) => {
            const matchedParty = findMentionedParty(`${n.title} ${n.body}`);
            return (
              <div key={n.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className={`font-semibold text-sm ${n.completed ? 'line-through text-slate-400' : ''}`}>{n.title}</h4>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-slate-500">
                      <button
                        type="button"
                        onClick={() => navigateTo('roznamcha', {date: n.date})}
                        title={lang === 'ur' ? 'اس دن کا روزنامچہ کھولیں' : 'Open Cashbook for this date'}
                        className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                      >
                        {n.date}
                      </button>
                      {n.reminderDate && <span>· {lang === 'ur' ? 'یاد دہانی' : 'Reminder'}: {n.reminderDate}</span>}
                      {matchedParty && (
                        <button
                          type="button"
                          onClick={() => navigateTo('khata', {partyId: matchedParty.id, partyKind: matchedParty.kind})}
                          className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 hover:underline font-sans"
                        >
                          <Link2 className="w-3 h-3" /> {matchedParty.name}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="no-print flex items-center gap-1">
                    <button type="button" onClick={() => upsertDiaryNote({...n, completed: !n.completed})} className="p-1 text-emerald-600"><CheckCircle2 className="w-4 h-4" /></button>
                    <button type="button" onClick={() => softDelete('diary', n.id)} className="p-1 text-rose-500"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
                {n.body && <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{n.body}</p>}
                {n.voiceTranscript && <p className="text-xs italic text-teal-700 dark:text-teal-300">{lang === 'ur' ? 'آواز' : 'Voice'}: {n.voiceTranscript}</p>}
                {n.photoDataUrl && <img src={n.photoDataUrl} alt={n.title} className="h-32 w-full object-cover rounded-lg border border-slate-100 dark:border-slate-800" />}
                {(n.actor || n.deviceName) && (
                  <p className="pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                    {lang === 'ur' ? 'اندراج کنندہ' : 'By'}: <strong className="text-slate-700 dark:text-slate-300">{n.actor || '—'}</strong>
                    {n.deviceName ? ` · ${lang === 'ur' ? 'آلہ' : 'Device'}: ${n.deviceName}` : ''}
                  </p>
                )}
              </div>
            );
          })
        )}
        </div>
        <PrintBrandFooter business={activeBusiness} lang={lang} />
      </div>
    </div>
  );
};
