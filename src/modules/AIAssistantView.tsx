import React, {useState} from 'react';
import {Send, FileUp, Bot} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {todayIso} from '../utils/export';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
}

export const AIAssistantView: React.FC = () => {
  const {data, activeBusiness, settings, addExpense, upsertParty, addLedgerEntry, upsertProduct, notify} = useERP();
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text:
        settings.language === 'ur'
          ? 'السلام علیکم! میں آپ کے کاروبار کا AI اسسٹنٹ ہوں۔ اسٹاک، منافع، ادھار وصولی، یا اخراجات کے بارے میں کچھ بھی پوچھیں — یا بل/کھاتہ کی تصویر اپلوڈ کریں۔'
          : 'Assalam-o-Alaikum! I am your IPKbizpro business assistant. Ask anything about your live stock, sales, Udhar recovery, expenses, or upload a photo/PDF bill to extract entries.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanMode, setScanMode] = useState<'stock' | 'ledger' | 'receipt'>('receipt');
  const [scanning, setScanning] = useState(false);

  const buildContext = () => ({
    business: activeBusiness.name,
    currency: activeBusiness.currencySymbol,
    today: todayIso(),
    productCount: data.products.length,
    lowStock: data.products.filter((p) => !p.archived && p.stockQty <= p.minStock).slice(0, 15).map((p) => ({name: p.name, qty: p.stockQty, min: p.minStock})),
    totalStockValue: data.products.reduce((s, p) => s + Math.max(0, p.stockQty) * p.costPrice, 0),
    todaySales: data.invoices.filter((i) => i.date === todayIso()).reduce((s, i) => s + i.total, 0),
    totalUdharReceivable: data.parties.filter((p) => p.kind === 'customer' && p.balance > 0).reduce((s, p) => s + p.balance, 0),
    topDebtors: data.parties.filter((p) => p.kind === 'customer' && p.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 8).map((p) => ({name: p.name, balance: p.balance})),
    totalPayables: data.parties.filter((p) => p.kind === 'supplier' && p.balance > 0).reduce((s, p) => s + p.balance, 0),
    cashBalances: data.accounts.map((a) => ({name: a.name, balance: a.balance})),
    totalExpenses: data.expenses.reduce((s, e) => s + e.amount, 0),
  });

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = input.trim();
    if (!q || busy) return;
    setMessages((m) => [...m, {role: 'user', text: q}]);
    setInput('');
    setBusy(true);
    try {
      const resp = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({message: q, language: settings.language, context: buildContext()}),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'AI error');
      setMessages((m) => [...m, {role: 'assistant', text: json.reply}]);
    } catch (err) {
      setMessages((m) => [...m, {role: 'assistant', text: `Error: ${err instanceof Error ? err.message : 'Unable to connect to AI service.'}`}]);
    } finally {
      setBusy(false);
    }
  };

  const handleScanUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanning(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const resp = await fetch('/api/ai/parse-document', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({data: base64, mimeType: file.type || 'image/jpeg', mode: scanMode}),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Scan failed');

      if (scanMode === 'receipt' && Array.isArray(json.entries)) {
        for (const row of json.entries) {
          addExpense({category: row.category || 'Other', scope: 'shop', title: row.title || 'Scanned Receipt', amount: Number(row.amount) || 0, date: row.date || todayIso(), note: row.note || ''});
        }
        setMessages((m) => [...m, {role: 'assistant', text: `Added ${json.entries.length} expense(s) from your receipt. ${json.summary || ''}`}]);
      } else if (scanMode === 'ledger' && Array.isArray(json.entries)) {
        for (const row of json.entries) {
          let p = data.parties.find((x) => x.name.toLowerCase() === String(row.partyName || '').toLowerCase());
          if (!p) p = upsertParty({kind: 'customer', name: row.partyName || 'Unknown', phone: '', address: '', balance: 0, creditLimit: 0, note: 'AI Scan'});
          addLedgerEntry({partyId: p.id, type: String(row.entryType).toLowerCase().includes('pay') ? 'payment' : 'credit', amount: Number(row.amount) || 0, date: row.date || todayIso(), note: row.note || 'Scanned entry'});
        }
        setMessages((m) => [...m, {role: 'assistant', text: `Imported ${json.entries.length} Khata entries. ${json.summary || ''}`}]);
      } else if (scanMode === 'stock' && Array.isArray(json.items)) {
        const now = new Date().toISOString();
        for (const item of json.items) {
          upsertProduct({
            id: `prd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            businessId: activeBusiness.id,
            name: item.name,
            sku: item.sku || `SKU-${Math.floor(Math.random() * 9000 + 1000)}`,
            barcode: '',
            category: item.category || 'General',
            brand: '',
            listName: 'AI Import',
            unit: item.unit || 'pcs',
            costPrice: Number(item.costPrice) || 0,
            salePrice: Number(item.salePrice) || Number(item.costPrice) || 0,
            stockQty: Number(item.qty) || 0,
            minStock: 5,
            damagedQty: 0,
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
        }
        setMessages((m) => [...m, {role: 'assistant', text: `Imported ${json.items.length} stock items. ${json.summary || ''}`}]);
      }
      notify('Document processed successfully', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Scan failed', 'error');
    } finally {
      setScanning(false);
      e.target.value = '';
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[calc(100vh-190px)] min-h-[460px]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-teal-700 dark:text-teal-400" />
          <h3 className="font-semibold text-sm">IPKbizpro AI Business Assistant</h3>
        </div>
        <div className="flex items-center gap-2">
          <select value={scanMode} onChange={(e) => setScanMode(e.target.value as typeof scanMode)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs">
            <option value="receipt">Receipt → Expense</option>
            <option value="stock">Invoice → Stock</option>
            <option value="ledger">Page → Khata</option>
          </select>
          <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">
            <FileUp className="w-3.5 h-3.5" />
            <span>{scanning ? 'Scanning...' : 'Scan Photo / PDF'}</span>
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={handleScanUpload} />
          </label>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                m.role === 'user'
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
              }`}
            >
              {m.text}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-slate-400">Thinking...</p>}
      </div>

      <form onSubmit={handleSend} className="p-3 border-t border-slate-100 dark:border-slate-800 flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about low stock, udhar reminders, daily sale, profit tips..."
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
        />
        <button type="submit" disabled={busy} className="rounded-xl bg-teal-700 px-4 py-2.5 text-white hover:bg-teal-800 disabled:opacity-50">
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
