import React, {useRef, useState} from 'react';
import {Mic, MicOff, Camera, Trash2, CheckCircle2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {todayIso} from '../utils/export';

export const DiaryView: React.FC = () => {
  const {data, upsertDiaryNote, softDelete, notify} = useERP();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [date, setDate] = useState(todayIso());
  const [reminderDate, setReminderDate] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [listening, setListening] = useState(false);
  const recRef = useRef<{stop: () => void} | null>(null);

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
    upsertDiaryNote({
      date,
      title: title.trim() || `Note ${date}`,
      body,
      voiceTranscript: voiceTranscript || undefined,
      photoDataUrl,
      reminderDate: reminderDate || undefined,
      completed: false,
    });
    setTitle('');
    setBody('');
    setVoiceTranscript('');
    setPhotoDataUrl(undefined);
    setReminderDate('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Diary Title / Reminder" className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Daily business notes, supplier promises, check details..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        {voiceTranscript && (
          <p className="text-xs bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 p-2.5 rounded-lg">
            Voice note: {voiceTranscript}
          </p>
        )}
        {photoDataUrl && (
          <img src={photoDataUrl} alt="Receipt attachment" className="h-28 w-auto rounded-lg border border-slate-200 object-cover" />
        )}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={toggleVoice} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium border ${listening ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-300 dark:border-slate-700'}`}>
              {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {listening ? 'Stop Voice' : 'Voice Note'}
            </button>
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium">
              <Camera className="w-3.5 h-3.5" /> Attach Photo
              <input type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
            </label>
            <input type="date" value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} title="Reminder Date" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs" />
          </div>
          <button type="button" onClick={handleSave} className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white">
            Save Entry
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.diary.length === 0 ? (
          <p className="col-span-full py-10 text-center text-sm text-slate-400">No diary notes yet.</p>
        ) : (
          data.diary.map((n) => (
            <div key={n.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className={`font-semibold text-sm ${n.completed ? 'line-through text-slate-400' : ''}`}>{n.title}</h4>
                  <p className="text-xs font-mono text-slate-500">{n.date}{n.reminderDate ? ` · Reminder: ${n.reminderDate}` : ''}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => upsertDiaryNote({...n, completed: !n.completed})} className="p-1 text-emerald-600"><CheckCircle2 className="w-4 h-4" /></button>
                  <button type="button" onClick={() => softDelete('diary', n.id)} className="p-1 text-rose-500"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
              {n.body && <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{n.body}</p>}
              {n.voiceTranscript && <p className="text-xs italic text-teal-700 dark:text-teal-300">Voice: {n.voiceTranscript}</p>}
              {n.photoDataUrl && <img src={n.photoDataUrl} alt={n.title} className="h-32 w-full object-cover rounded-lg border border-slate-100 dark:border-slate-800" />}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
