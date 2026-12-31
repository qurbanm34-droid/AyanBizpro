import React, {useEffect, useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {
  Cloud,
  Shield,
  Download,
  Upload,
  Lock,
  Plus,
  KeyRound,
  LogOut,
  CheckCircle2,
  HardDrive,
  Trash2,
  FolderSync,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import type {StaffRole, UiScale} from '../types/erp';
import type {ParsedBackupResult} from '../utils/backupImporter';
import {decryptEscrow, encryptEscrow, hashPin} from '../utils/crypto';
import {downloadJsonFile, makeId, todayIso} from '../utils/export';
import {PWAInstallButton} from '../components/PWAComponents';
import {ServerAuthPanel} from '../components/ServerAuthPanel';
import {ThemePicker} from '../components/ThemePicker';

const ROLES: StaffRole[] = ['Owner', 'Manager', 'Salesperson', 'Stock Manager', 'Accountant'];

export const SettingsView: React.FC = () => {
  const {
    settings,
    updateSettings,
    businesses,
    activeBusiness,
    switchBusiness,
    addBusiness,
    updateBusiness,
    data,
    upsertStaff,
    activeStaff,
    user,
    syncState,
    loginWithGoogle,
    logout,
    pushAllLocalToCloud,
    rollingBackupMeta,
    manualBackupsMeta,
    runBackupNow,
    exportFullWorkspaceJson,
    restoreFullWorkspaceJson,
    previewBackupJson,
    importBackupJson,
    offlineBackups,
    saveLocalOfflineBackup,
    restoreLocalOfflineBackup,
    deleteLocalOfflineBackup,
    folderSyncMode,
    linkedFolderName,
    lastFolderSaveAt,
    folderSyncError,
    linkLocalFolder,
    unlinkLocalFolder,
    saveToLocalFolderNow,
    loadFromLocalFolderNow,
    exportBusinessLanPacket,
    importLanPacket,
    addEscrowEntry,
    removeEscrowEntry,
    setIsLocked,
    notify,
    navFocus,
    clearNavFocus,
  } = useERP();

  const [tab, setTab] = useState<'business' | 'prefs' | 'security' | 'sync' | 'audit'>(() => {
    try {
      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('joinCode')) {
        return 'sync';
      }
    } catch {
      // ignore
    }
    return 'business';
  });

  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.tab === 'business' || navFocus.tab === 'prefs' || navFocus.tab === 'security' || navFocus.tab === 'sync' || navFocus.tab === 'audit') {
      setTab(navFocus.tab);
    }
    clearNavFocus();
  }, [navFocus, clearNavFocus]);
  const [newBizName, setNewBizName] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('Salesperson');
  const [staffPhone, setStaffPhone] = useState('');
  const [escrowPass, setEscrowPass] = useState('');
  const [escrowLabel, setEscrowLabel] = useState('');
  const [escrowUnlockId, setEscrowUnlockId] = useState<string | null>(null);
  const [escrowUnlockPass, setEscrowUnlockPass] = useState('');
  const [lanPaste, setLanPaste] = useState('');

  // Universal JSON backup importer state
  const [importRawText, setImportRawText] = useState('');
  const [importPasteOpen, setImportPasteOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ParsedBackupResult | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importIntoCurrent, setImportIntoCurrent] = useState(true);
  const [importError, setImportError] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [offlineLabel, setOfflineLabel] = useState('');

  const handleSavePin = async () => {
    if (pinDraft.length < 4) return notify('PIN must be at least 4 digits', 'error');
    const h = await hashPin(pinDraft);
    updateSettings({pinEnabled: true, pinHash: h});
    setPinDraft('');
    notify('App Lock PIN saved', 'success');
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      // Keep original crisp image if <= 900KB
      if (file.size <= 900 * 1024) {
        updateBusiness(activeBusiness.id, {logoDataUrl: rawDataUrl});
        notify(settings.language === 'ur' ? 'کاروبار کا لوگو محفوظ ہو گیا' : 'Business logo saved (HD)', 'success');
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 1024;
        const ratio = Math.min(1, maxSide / Math.max(img.width || maxSide, img.height || maxSide));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.width || maxSide) * ratio));
        canvas.height = Math.max(1, Math.round((img.height || maxSide) * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const isPng = file.type.includes('png') || file.type.includes('webp');
        const cleanDataUrl = isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.94);
        updateBusiness(activeBusiness.id, {logoDataUrl: cleanDataUrl});
        notify(settings.language === 'ur' ? 'کاروبار کا لوگو محفوظ ہو گیا' : 'Business logo saved (HD)', 'success');
      };
      img.onerror = () => {
        updateBusiness(activeBusiness.id, {logoDataUrl: rawDataUrl});
        notify(settings.language === 'ur' ? 'کاروبار کا لوگو محفوظ ہو گیا' : 'Business logo saved', 'success');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const parseForPreview = (text: string, label: string) => {
    setImportError(null);
    setImportPreview(null);
    setImportRawText(text);
    setImportFileName(label);
    if (!text.trim()) return;
    try {
      const result = previewBackupJson(text);
      setImportPreview(result);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not parse backup JSON file.');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      parseForPreview(text, file.name);
    } catch {
      setImportError('Failed to read the selected file on this device. Try pasting the JSON text instead.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = () => {
    if (!importRawText.trim()) return;
    try {
      importBackupJson(importRawText, importMode, importMode === 'merge' ? importIntoCurrent : false);
      setImportRawText('');
      setImportPreview(null);
      setImportFileName('');
      setImportError(null);
      setImportPasteOpen(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleEscrowSave = async () => {
    if (escrowPass.length < 6) return notify('Use a passphrase of at least 6 characters', 'error');
    const plain = JSON.stringify(exportFullWorkspaceJson());
    const enc = await encryptEscrow(plain, escrowPass);
    addEscrowEntry({
      id: makeId('esc'),
      label: escrowLabel.trim() || `Escrow Snapshot ${todayIso()}`,
      createdAt: new Date().toISOString(),
      recordCount: data.products.length + data.invoices.length + data.parties.length + data.ledgerEntries.length,
      ...enc,
    });
    setEscrowPass('');
    setEscrowLabel('');
  };

  const handleEscrowRestore = async (id: string, pass: string) => {
    const entry = data.escrow.find((x) => x.id === id);
    if (!entry) return;
    if (!pass) return notify('Enter your Escrow Vault passphrase', 'error');
    try {
      const plain = await decryptEscrow(entry.ciphertext, entry.iv, entry.salt, pass);
      restoreFullWorkspaceJson(JSON.parse(plain) as Record<string, unknown>);
      setEscrowUnlockId(null);
      setEscrowUnlockPass('');
    } catch {
      notify('Wrong passphrase or corrupted escrow entry', 'error');
    }
  };

  const linkPayload = JSON.stringify({
    app: 'IPKbizpro',
    businessId: activeBusiness.id,
    businessName: activeBusiness.name,
    url: typeof window !== 'undefined' ? window.location.origin : '',
  });

  return (
    <div className="space-y-4">
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
          {([
            ['business', settings.language === 'ur' ? 'کاروبار' : 'Business Profiles'],
            ['prefs', settings.language === 'ur' ? 'زبان اور اصول' : 'Language, Scale & Rules'],
            ['security', settings.language === 'ur' ? 'لاک اور اسٹاف' : 'App Lock & Staff Roles'],
            ['sync', settings.language === 'ur' ? 'ڈویلپر / ڈیوائس لنک اور سنک' : 'Accounts, Dev & Device Link'],
            ['audit', settings.language === 'ur' ? 'آڈٹ لاگز' : 'Audit Logs'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'business' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-sm">
                {settings.language === 'ur' ? `کاروباری پروفائلز (${businesses.length})` : `Multi-Business Switcher (${businesses.length})`}
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newBizName}
                  onChange={(e) => setNewBizName(e.target.value)}
                  placeholder={settings.language === 'ur' ? 'نئے کاروبار کا نام' : 'New business name'}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newBizName.trim()) return;
                    addBusiness({
                      name: newBizName.trim(),
                      ownerName: 'Israr',
                      phone: '',
                      address: '',
                      businessType: 'Retail Store',
                      invoiceFooter: 'Thank you for your business!',
                      currencySymbol: 'Rs',
                      taxEnabled: false,
                      taxRate: 0,
                      openingDate: todayIso(),
                      allowNegativeStock: false,
                      costingMethod: 'weighted_average',
                      archived: false,
                      notifications: activeBusiness.notifications,
                    });
                    setNewBizName('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Plus className="w-3.5 h-3.5" /> {settings.language === 'ur' ? 'شامل کریں' : 'Add'}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {businesses.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => switchBusiness(b.id)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${b.id === activeBusiness.id ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  {b.logoDataUrl && (
                    <img src={b.logoDataUrl} alt={b.name} className="w-4 h-4 rounded object-cover" />
                  )}
                  <span>{b.name} {b.archived ? (settings.language === 'ur' ? '(محفوظ شدہ)' : '(Archived)') : ''}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Business Owner's Own Logo Upload with Live Preview & Remove */}
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/40 p-3">
              <div className="flex items-center gap-3">
                {activeBusiness.logoDataUrl ? (
                  <img
                    src={activeBusiness.logoDataUrl}
                    alt={activeBusiness.name}
                    className="w-14 h-14 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-[10px] text-slate-400 text-center px-1 shrink-0">
                    {settings.language === 'ur' ? 'کوئی لوگو نہیں' : 'No Logo'}
                  </div>
                )}
                <div>
                  <p className="text-xs font-semibold">
                    {settings.language === 'ur' ? 'کاروبار / دکان کا لوگو' : 'Business / Shop Logo'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {settings.language === 'ur'
                      ? 'یہ لوگو آپ کی رسیدوں، رپورٹس، روزنامچہ اور PDF پر IPKbizpro ایپ لوگو کے ساتھ پرنٹ ہوگا۔'
                      : 'Printed alongside the IPKbizpro app logo on your Receipts, Reports, Cashbook, and PDFs.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 hover:opacity-90 px-3 py-2 text-xs font-medium text-white">
                  <Upload className="w-3.5 h-3.5" />
                  {settings.language === 'ur' ? 'کاروبار کا لوگو اپلوڈ کریں' : 'Upload Business Logo'}
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                </label>
                {activeBusiness.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateBusiness(activeBusiness.id, {logoDataUrl: undefined})}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 px-3 py-2 text-xs font-medium text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {settings.language === 'ur' ? 'ہٹائیں' : 'Remove'}
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'دکان / کاروبار کا نام' : 'Shop / Business Name'}</label>
              <input type="text" value={activeBusiness.name} onChange={(e) => updateBusiness(activeBusiness.id, {name: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'مالک کا نام' : 'Owner Name'}</label>
              <input type="text" value={activeBusiness.ownerName} onChange={(e) => updateBusiness(activeBusiness.id, {ownerName: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'فون نمبر' : 'Phone'}</label>
              <input type="text" value={activeBusiness.phone} onChange={(e) => updateBusiness(activeBusiness.id, {phone: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'کاروبار کی قسم' : 'Business Type'}</label>
              <input type="text" value={activeBusiness.businessType} onChange={(e) => updateBusiness(activeBusiness.id, {businessType: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'پتہ' : 'Address'}</label>
              <input type="text" value={activeBusiness.address} onChange={(e) => updateBusiness(activeBusiness.id, {address: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'کرنسی علامت' : 'Currency Symbol'}</label>
              <input type="text" value={activeBusiness.currencySymbol} onChange={(e) => updateBusiness(activeBusiness.id, {currencySymbol: e.target.value || 'Rs'})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'شروع کی تاریخ' : 'Opening Date'}</label>
              <input type="date" value={activeBusiness.openingDate} onChange={(e) => updateBusiness(activeBusiness.id, {openingDate: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div className="flex items-center gap-3 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={activeBusiness.taxEnabled} onChange={(e) => updateBusiness(activeBusiness.id, {taxEnabled: e.target.checked})} className="accent-teal-700" />
                {settings.language === 'ur' ? 'ٹیکس شامل کریں' : 'Enable Tax'}
              </label>
              <input type="number" value={activeBusiness.taxRate} onChange={(e) => updateBusiness(activeBusiness.id, {taxRate: Number(e.target.value) || 0})} className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-sm font-mono" />
              <span className="text-xs text-slate-500">%</span>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-500 mb-1">{settings.language === 'ur' ? 'رسید کا اختتامی پیغام' : 'Invoice Footer'}</label>
              <input type="text" value={activeBusiness.invoiceFooter} onChange={(e) => updateBusiness(activeBusiness.id, {invoiceFooter: e.target.value})} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
        </div>
      )}

      {tab === 'prefs' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-semibold text-sm">Language (RTL Support)</h4>
              <p className="text-xs text-slate-500">Toggle English and Urdu across the entire ERP.</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-1">
              <button type="button" onClick={() => updateSettings({language: 'en'})} className={`px-3 py-1.5 text-xs font-medium rounded ${settings.language === 'en' ? 'bg-teal-700 text-white' : ''}`}>English (en)</button>
              <button type="button" onClick={() => updateSettings({language: 'ur'})} className={`px-3 py-1.5 text-xs font-medium rounded ${settings.language === 'ur' ? 'bg-teal-700 text-white' : ''}`}>اردو (ur)</button>
            </div>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
            <div>
              <h4 className="font-semibold text-sm">
                {settings.language === 'ur' ? 'تھیم اور رنگ (8 پروفیشنل تھیمز)' : 'Theme & Colors (8 Curated Themes)'}
              </h4>
              <p className="text-xs text-slate-500">
                {settings.language === 'ur'
                  ? 'اپنی پسند کی لائٹ یا ڈارک تھیم منتخب کریں — پوری ایپ کے رنگ فوراً تبدیل ہو جائیں گے۔'
                  : 'Pick any Light or Dark color theme — updates buttons, sidebar, borders, and surfaces across the entire app.'}
              </p>
            </div>
            <ThemePicker variant="grid" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
            <div>
              <h4 className="font-semibold text-sm">Button & Font Size (All Tabs)</h4>
              <p className="text-xs text-slate-500">Adjusts text and button sizing globally.</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-1">
              {(['compact', 'normal', 'large', 'xlarge'] as UiScale[]).map((sc) => (
                <button key={sc} type="button" onClick={() => updateSettings({uiScale: sc})} className={`px-3 py-1.5 text-xs font-medium rounded capitalize ${settings.uiScale === sc ? 'bg-teal-700 text-white' : ''}`}>{sc}</button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
            <h4 className="font-semibold text-sm">Stock & Costing Rules</h4>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={activeBusiness.allowNegativeStock} onChange={(e) => updateBusiness(activeBusiness.id, {allowNegativeStock: e.target.checked})} className="accent-teal-700" />
              Allow Negative Stock during POS Sales
            </label>
            <div className="flex items-center gap-3">
              <span className="text-sm">Costing Method:</span>
              <select value={activeBusiness.costingMethod} onChange={(e) => updateBusiness(activeBusiness.id, {costingMethod: e.target.value as 'weighted_average' | 'fifo'})} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm">
                <option value="weighted_average">Weighted Average</option>
                <option value="fifo">FIFO (First In First Out)</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
            <h4 className="font-semibold text-sm">Notifications</h4>
            {([
              ['lowStock', 'Low Stock Alerts'],
              ['overdueUdhar', 'Overdue Udhar Alerts'],
              ['supplierPayables', 'Supplier Payables Alerts'],
              ['failedSync', 'Failed Sync Alerts'],
              ['backupReminders', 'Backup Reminders'],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={activeBusiness.notifications[key]}
                  onChange={(e) => updateBusiness(activeBusiness.id, {notifications: {...activeBusiness.notifications, [key]: e.target.checked}})}
                  className="accent-teal-700"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 flex items-center justify-between">
            <div>
              <h4 className="font-semibold text-sm">Install Web App (PWA)</h4>
              <p className="text-xs text-slate-500">Install on PC Desktop, Android, or iPhone Home Screen.</p>
            </div>
            <PWAInstallButton lang={settings.language} alwaysShowGuide />
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2"><Lock className="w-4 h-4 text-teal-700" /> PIN / App Lock</h3>
            <div className="flex flex-wrap items-center gap-2">
              <input type="password" inputMode="numeric" maxLength={6} value={pinDraft} onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))} placeholder="Set 4–6 digit PIN" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
              <button type="button" onClick={handleSavePin} className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white">Enable PIN Lock</button>
              {settings.pinEnabled && (
                <>
                  <button type="button" onClick={() => setIsLocked(true)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium">Lock Now</button>
                  <button type="button" onClick={() => updateSettings({pinEnabled: false, pinHash: ''})} className="rounded-lg text-xs text-rose-600 px-2 py-2">Disable</button>
                </>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-700" />
              {settings.language === 'ur' ? 'اسٹاف رولز، آپریٹر اور ذاتی دستخط (PNG)' : 'Staff Roles, Active Operator & Personal Signature (PNG)'}
            </h3>
            <p className="text-xs text-slate-500">
              {settings.language === 'ur' ? 'موجودہ آپریٹر:' : 'Current Operator:'}{' '}
              <strong className="text-slate-900 dark:text-slate-100">{activeStaff.name} ({activeStaff.role})</strong>
              {' · '}
              {settings.language === 'ur'
                ? 'ہر صارف اپنا ایک PNG دستخط اپ لوڈ کر سکتا ہے جو ہر رسید، کھاتہ اور PDF پر خود آئے گا۔'
                : 'Each user can upload one transparent PNG signature that appears automatically on every receipt, ledger, and PDF they issue.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input type="text" value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder={settings.language === 'ur' ? 'صارف کا نام' : 'Staff name'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as StaffRole)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <input type="text" value={staffPhone} onChange={(e) => setStaffPhone(e.target.value)} placeholder={settings.language === 'ur' ? 'فون نمبر' : 'Phone'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
              <button
                type="button"
                onClick={() => {
                  if (!staffName.trim()) return;
                  upsertStaff({name: staffName.trim(), role: staffRole, phone: staffPhone, active: true});
                  setStaffName('');
                  setStaffPhone('');
                }}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-2 text-xs font-medium text-white"
              >
                {settings.language === 'ur' ? 'اسٹاف شامل کریں' : 'Add Staff'}
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
              {data.staff.map((s) => (
                <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{s.name}</span>
                    <span className="ms-2 text-xs text-slate-500">{s.role}</span>
                    {s.phone && <span className="ms-2 text-xs font-mono text-slate-400">{s.phone}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {s.signatureDataUrl ? (
                      <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-white px-2 py-1">
                        <img
                          src={s.signatureDataUrl}
                          alt={`${s.name} signature`}
                          className="h-7 max-w-[90px] object-contain"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            upsertStaff({
                              id: s.id,
                              name: s.name,
                              role: s.role,
                              phone: s.phone,
                              active: s.active,
                              signatureDataUrl: undefined,
                            })
                          }
                          className="text-[11px] text-rose-600 hover:underline px-1"
                        >
                          {settings.language === 'ur' ? 'ہٹائیں' : 'Remove'}
                        </button>
                      </div>
                    ) : null}
                    <label className="cursor-pointer rounded-lg border border-teal-600/40 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap">
                      {s.signatureDataUrl
                        ? (settings.language === 'ur' ? 'دستخط بدلیں (PNG)' : 'Change Sign (PNG)')
                        : (settings.language === 'ur' ? 'دستخط اپ لوڈ (PNG)' : 'Upload Sign (PNG)')}
                      <input
                        type="file"
                        accept="image/png"
                        className="hidden"
                        onChange={(ev) => {
                          const file = ev.target.files?.[0];
                          ev.target.value = '';
                          if (!file) return;
                          if (!file.type.includes('png') && !file.name.toLowerCase().endsWith('.png')) {
                            notify(
                              settings.language === 'ur'
                                ? 'براہ کرم صرف PNG دستخط فائل منتخب کریں'
                                : 'Please upload a PNG file for a clean transparent signature',
                              'error',
                            );
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => {
                            const rawDataUrl = String(reader.result || '');
                            const img = new Image();
                            img.onload = () => {
                              const maxW = 1000;
                              const maxH = 400;
                              const w = img.width || maxW;
                              const h = img.height || maxH;
                              // Keep original untouched transparent PNG when already compact & crisp
                              if (w <= maxW && h <= maxH && file.size <= 600 * 1024) {
                                upsertStaff({
                                  id: s.id,
                                  name: s.name,
                                  role: s.role,
                                  phone: s.phone,
                                  active: s.active,
                                  signatureDataUrl: rawDataUrl,
                                });
                                return;
                              }
                              const ratio = Math.min(1, maxW / w, maxH / h);
                              const canvas = document.createElement('canvas');
                              canvas.width = Math.max(1, Math.round(w * ratio));
                              canvas.height = Math.max(1, Math.round(h * ratio));
                              const ctx = canvas.getContext('2d');
                              if (!ctx) return;
                              ctx.imageSmoothingEnabled = true;
                              ctx.imageSmoothingQuality = 'high';
                              // Keep pure transparent PNG background at HD resolution
                              ctx.clearRect(0, 0, canvas.width, canvas.height);
                              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                              const cleanPng = canvas.toDataURL('image/png');
                              upsertStaff({
                                id: s.id,
                                name: s.name,
                                role: s.role,
                                phone: s.phone,
                                active: s.active,
                                signatureDataUrl: cleanPng,
                              });
                            };
                            img.onerror = () => {
                              notify(settings.language === 'ur' ? 'PNG تصویر پڑھنے میں مسئلہ آیا' : 'Could not read PNG signature image', 'error');
                            };
                            img.src = rawDataUrl;
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => updateSettings({activeStaffId: s.id})}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${settings.activeStaffId === s.id ? 'bg-teal-700 text-white' : 'border border-slate-300 dark:border-slate-700'}`}
                    >
                      {settings.activeStaffId === s.id ? (settings.language === 'ur' ? 'فعال' : 'Active') : (settings.language === 'ur' ? 'منتخب کریں' : 'Switch')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'sync' && (
        <div className="space-y-4">
          <ServerAuthPanel />

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Cloud className="w-4 h-4 text-teal-700" />
              {settings.language === 'ur'
                ? 'Google سائن ان اور کلاؤڈ بیک اپ (اختیاری)'
                : 'Google Sign-In & Cloud Backup (Optional)'}
            </h3>
            {user ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm">
                  <p className="font-semibold flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-600" /> {user.email}</p>
                  <p className="text-xs text-slate-500">
                    {settings.language === 'ur'
                      ? `حالت: ${syncState} · آلہ: ${settings.deviceName}`
                      : `Status: ${syncState} · Device: ${settings.deviceName}`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={pushAllLocalToCloud} className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">
                    {settings.language === 'ur' ? 'ابھی کلاؤڈ پر سنک کریں' : 'Sync All Local Now'}
                  </button>
                  <button type="button" onClick={logout} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs">
                    <LogOut className="w-3.5 h-3.5" /> {settings.language === 'ur' ? 'سائن آؤٹ' : 'Sign Out'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  {settings.language === 'ur'
                    ? 'آف لائن ڈیٹا خودکار طور پر اس ڈیوائس میں محفوظ رہتا ہے اور انٹرنیٹ آتے ہی سنک ہو جاتا ہے۔ ویب براؤزر میں Google سائن ان استعمال کریں؛ APK اور EXE کے لیے اوپر دیا گیا "سائن ان / لنک کوڈ" سنک بہترین کام کرتا ہے۔'
                    : 'All edits work offline first and sync automatically when online. Google Sign-In works best on authorized web browsers; for APK, EXE, and multi-user staff sync, use the Username / Password & Link Code panel above.'}
                </p>
                <button type="button" onClick={loginWithGoogle} className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-sm font-medium text-white">
                  {settings.language === 'ur' ? 'Google سے سائن ان کریں' : 'Sign in with Google'}
                </button>
              </div>
            )}
            <p className="text-[11px] text-slate-500 border-t border-slate-100 dark:border-slate-800 pt-2">
              {settings.language === 'ur'
                ? 'اگر Google سائن ان میں auth/internal-error آئے تو اس کی وجہ Firebase Authorized Domains یا APK/EXE WebView/بلاک شدہ پاپ اپ ہوتا ہے۔ ایسی صورت میں اوپر یوزرنیم/پاس ورڈ اور لنک کوڈ والا ملٹی ڈیوائس سنک فوری استعمال کریں۔'
                : 'Tip: If Google Sign-In shows auth/internal-error (common inside APK/EXE WebView, iframes, or unauthorized domains), use the built-in Username / Password & Link Code sync above instead.'}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Permanent Device Linking & LAN Sync */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-semibold">Permanent Device Link & LAN Packet Sync</h3>
              <div className="flex items-center gap-4">
                <div className="bg-white p-2 rounded-lg border border-slate-200 shrink-0">
                  <QRCodeSVG value={linkPayload} size={88} />
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                  <p className="font-medium text-slate-900 dark:text-slate-100">{settings.deviceName}</p>
                  <p>Scan QR on mobile or exchange an offline LAN sync packet directly between devices.</p>
                  <button
                    type="button"
                    onClick={() => downloadJsonFile(`IPKbizpro_LAN_${activeBusiness.id}.json`, JSON.parse(exportBusinessLanPacket()))}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-medium"
                  >
                    <Download className="w-3 h-3" /> Export LAN Packet
                  </button>
                </div>
              </div>
              <textarea value={lanPaste} onChange={(e) => setLanPaste(e.target.value)} rows={2} placeholder="Paste LAN sync packet JSON to merge..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono" />
              {lanPaste.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      importLanPacket(lanPaste);
                      setLanPaste('');
                    } catch {
                      notify('Invalid LAN packet JSON', 'error');
                    }
                  }}
                  className="rounded-lg bg-slate-900 dark:bg-teal-700 px-3 py-1.5 text-xs text-white"
                >
                  Merge LAN Packet
                </button>
              )}
            </div>

            {/* 8-Hour Rolling Single-File Auto-Backup & Manual Backup */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-semibold">8-Hour Rolling Auto-Backup & Restore</h3>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={settings.autoBackupEnabled} onChange={(e) => updateSettings({autoBackupEnabled: e.target.checked})} className="accent-teal-700" />
                Auto-overwrite single rolling backup file every 8 hours (no duplicates)
              </label>
              {rollingBackupMeta ? (
                <p className="text-xs font-mono text-slate-500">
                  Last Auto-Backup: {rollingBackupMeta.updatedAt.slice(0, 16).replace('T', ' ')} · {rollingBackupMeta.recordCount} records · {(rollingBackupMeta.sizeBytes / 1024).toFixed(1)} KB
                </p>
              ) : (
                <p className="text-xs text-slate-500">No rolling auto-backup recorded yet.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void runBackupNow('manual')} className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">Backup Slot Now</button>
                <button type="button" onClick={() => downloadJsonFile(`IPKbizpro_FullBackup_${todayIso()}.json`, exportFullWorkspaceJson())} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
                  <Download className="w-3.5 h-3.5" /> Download JSON
                </button>
                <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
                  <Upload className="w-3.5 h-3.5" /> Upload Backup (.json)
                  <input type="file" accept=".json,application/json,text/plain,*/*" className="hidden" onChange={handleRestoreFile} />
                </label>
              </div>
              {manualBackupsMeta.length > 0 && (
                <p className="text-[11px] text-slate-400">Saved manual slots: {manualBackupsMeta.length}</p>
              )}
            </div>
          </div>

          {/* Universal .json Backup Importer with Preview & Merge/Replace */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Upload className="w-4 h-4 text-teal-700" />
                  Smart Universal .json Backup Importer
                </h3>
                <p className="text-xs text-slate-500">
                  Works on mobile & PC — supports IPKbizpro backups, LAN packets, and older flat JSON exports (Stock, Khata, Invoices, Expenses, Cashbook, Diary).
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white">
                  <Upload className="w-3.5 h-3.5" /> Select .json File
                  <input type="file" accept=".json,application/json,text/plain,*/*" className="hidden" onChange={handleRestoreFile} />
                </label>
                <button
                  type="button"
                  onClick={() => setImportPasteOpen((v) => !v)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium"
                >
                  {importPasteOpen ? 'Hide Paste Box' : 'Paste JSON Text'}
                </button>
              </div>
            </div>

            {importPasteOpen && (
              <div className="space-y-2">
                <textarea
                  value={importRawText}
                  onChange={(e) => setImportRawText(e.target.value)}
                  rows={5}
                  placeholder="Paste your .json backup contents here..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => parseForPreview(importRawText, 'Pasted JSON')}
                  className="rounded-lg bg-slate-900 dark:bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Preview Pasted JSON
                </button>
              </div>
            )}

            {importError && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
                {importError}
              </div>
            )}

            {importPreview && (
              <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{importFileName || 'Backup Preview'}</span>
                    <span className="ms-2 text-slate-500">Format: <code className="font-mono">{importPreview.format}</code></span>
                  </div>
                  <span className="font-mono font-bold text-teal-800 dark:text-teal-300 tabular-nums">
                    {importPreview.totalRecords} total records
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  {Object.entries(importPreview.counts).filter(([, n]) => n > 0).map(([k, n]) => (
                    <div key={k} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <span className="capitalize text-slate-600 dark:text-slate-400">
                        {k === 'roznamcha'
                          ? settings.language === 'ur'
                            ? 'روزنامچہ'
                            : 'Cashbook'
                          : k === 'diary'
                            ? settings.language === 'ur'
                              ? 'ڈائری'
                              : 'Diary'
                            : k === 'expenses'
                              ? settings.language === 'ur'
                                ? 'اخراجات'
                                : 'Expenses'
                              : k}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{n}</span>
                    </div>
                  ))}
                </div>
                {importPreview.warnings.length > 0 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">{importPreview.warnings.join(' ')}</p>
                )}
                {importPreview.diagnostics && (
                  <details
                    open={(importPreview.counts.roznamcha || 0) === 0 || (importPreview.counts.diary || 0) === 0 || (importPreview.counts.expenses || 0) === 0}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-2.5 text-[11px]"
                  >
                    <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2">
                      <span>
                        {settings.language === 'ur'
                          ? 'فائل میں ملنے والی JSON Keys (چیک کریں)'
                          : 'JSON Keys Found (Diagnostic)'}
                      </span>
                    </summary>
                    <div className="mt-2 space-y-1.5 text-slate-600 dark:text-slate-400">
                      <p>
                        <strong className="text-slate-800 dark:text-slate-200">Top-level:</strong>{' '}
                        <code className="font-mono">{importPreview.diagnostics.topLevelKeys.join(', ') || '(none)'}</code>
                      </p>
                      {importPreview.diagnostics.arrays.length > 0 && (
                        <div className="max-h-36 overflow-y-auto space-y-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2 font-mono text-[10px]">
                          {importPreview.diagnostics.arrays.map((a) => (
                            <div key={a.key}>
                              <span className="text-teal-700 dark:text-teal-400 font-semibold">{a.key}</span> [{a.count}]
                              {a.sampleKeys.length > 0 ? `: { ${a.sampleKeys.join(', ')} }` : ''}
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const txt = JSON.stringify(importPreview.diagnostics, null, 2);
                          try {
                            void navigator.clipboard?.writeText(txt);
                            notify(settings.language === 'ur' ? 'JSON keys کاپی ہو گئیں' : 'JSON structure copied', 'success');
                          } catch {
                            notify(txt.slice(0, 120), 'info');
                          }
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        {settings.language === 'ur' ? 'Keys کاپی کریں' : 'Copy JSON Keys'}
                      </button>
                    </div>
                  </details>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name="importMode" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} className="accent-teal-700" />
                      <span>{settings.language === 'ur' ? 'ملا کر امپورٹ (موجودہ ڈیٹا محفوظ)' : 'Merge (keep existing data)'}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name="importMode" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} className="accent-rose-600" />
                      <span>{settings.language === 'ur' ? 'پورا ڈیٹا تبدیل کریں' : 'Replace all data'}</span>
                    </label>
                    {importMode === 'merge' && (
                      <label className="flex items-center gap-1.5 cursor-pointer text-teal-800 dark:text-teal-300">
                        <input
                          type="checkbox"
                          checked={importIntoCurrent}
                          onChange={(e) => setImportIntoCurrent(e.target.checked)}
                          className="accent-teal-700"
                        />
                        <span>
                          {settings.language === 'ur'
                            ? `موجودہ کاروبار (${activeBusiness.name}) میں ڈالیں`
                            : `Merge into active shop (${activeBusiness.name})`}
                        </span>
                      </label>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {setImportPreview(null); setImportRawText(''); setImportFileName('');}}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs"
                    >
                      {settings.language === 'ur' ? 'منسوخ' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImport}
                      className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      {settings.language === 'ur'
                        ? `${importPreview.totalRecords} ریکارڈ امپورٹ کریں`
                        : `Import ${importPreview.totalRecords} Records`}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Offline Backup Vault (IndexedDB) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-teal-700" />
                  Offline Backup Vault (Saved Locally on This Device)
                </h3>
                <p className="text-xs text-slate-500">
                  Stores full workspace backups inside this device&apos;s IndexedDB — works completely offline with zero internet required.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={offlineLabel}
                onChange={(e) => setOfflineLabel(e.target.value)}
                placeholder="Backup label (optional)"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  void saveLocalOfflineBackup(offlineLabel);
                  setOfflineLabel('');
                }}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
              >
                Save Offline Snapshot
              </button>
              <button
                type="button"
                onClick={() => downloadJsonFile(`IPKbizpro_OfflineBackup_${todayIso()}.json`, exportFullWorkspaceJson())}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Export .json Copy
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {offlineBackups.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">No offline snapshots saved on this device yet.</p>
              ) : (
                offlineBackups.map((bk) => (
                  <div key={bk.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold">{bk.label}</span>
                      <span className="ms-2 text-slate-500 font-mono">
                        {bk.createdAt.slice(0, 16).replace('T', ' ')} · {bk.recordCount} records · {(bk.sizeBytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            downloadJsonFile(`${bk.label.replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`, JSON.parse(bk.json));
                          } catch {
                            notify('Could not export snapshot', 'error');
                          }
                        }}
                        className="text-slate-600 dark:text-slate-300 hover:underline"
                      >
                        Download
                      </button>
                      <button type="button" onClick={() => restoreLocalOfflineBackup(bk.id, 'merge')} className="text-teal-700 dark:text-teal-400 font-medium hover:underline">
                        Merge Restore
                      </button>
                      <button type="button" onClick={() => restoreLocalOfflineBackup(bk.id, 'replace')} className="text-amber-700 dark:text-amber-400 hover:underline">
                        Replace
                      </button>
                      <button type="button" onClick={() => void deleteLocalOfflineBackup(bk.id)} className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded" aria-label="Delete offline backup">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Local App Folder Sync (PC .exe / Mobile .apk / Chrome & Edge Folder) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <FolderSync className="w-4 h-4 text-teal-700" />
                  Local App Folder Storage (PC .exe / Mobile .apk)
                </h3>
                <p className="text-xs text-slate-500">
                  {folderSyncMode === 'native_exe'
                    ? 'Desktop .exe mode active — auto-saving inside your IPKbizpro-Data folder.'
                    : folderSyncMode === 'native_apk'
                      ? 'Android .apk mode active — auto-saving inside Documents/IPKbizpro.'
                      : 'Link a folder on your PC (e.g., IPKbizpro-Data) to automatically mirror IPKbizpro_LiveData.json offline. Inside the .exe and .apk apps this connects automatically.'}
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Mode: {folderSyncMode === 'native_exe' ? 'Windows .exe' : folderSyncMode === 'native_apk' ? 'Android .apk' : folderSyncMode === 'browser_folder' ? 'PC Folder Ready' : 'IndexedDB Only'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-slate-500">Folder: </span>
                <span className="font-mono font-semibold">{linkedFolderName || 'Not linked yet'}</span>
                {lastFolderSaveAt && (
                  <span className="ms-3 text-slate-500 font-mono">
                    Last saved: {lastFolderSaveAt.slice(0, 16).replace('T', ' ')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(folderSyncMode === 'browser_folder' || folderSyncMode === 'native_exe' || folderSyncMode === 'native_apk') && (
                  <button
                    type="button"
                    onClick={() => void linkLocalFolder()}
                    className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {linkedFolderName ? (folderSyncMode === 'browser_folder' ? 'Change Folder' : 'Verify Folder') : 'Select IPKbizpro Folder'}
                  </button>
                )}
                {linkedFolderName && (
                  <>
                    <button
                      type="button"
                      onClick={() => void saveToLocalFolderNow(true)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                    >
                      Save Folder Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadFromLocalFolderNow()}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                    >
                      Merge from Folder
                    </button>
                    {folderSyncMode === 'browser_folder' && (
                      <button
                        type="button"
                        onClick={() => void unlinkLocalFolder()}
                        className="rounded-lg text-xs text-rose-600 px-2 py-1.5"
                      >
                        Disconnect
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {folderSyncError && (
              <p className="text-xs text-amber-700 dark:text-amber-400">{folderSyncError}</p>
            )}
            <p className="text-[11px] text-slate-500">
              How PC ↔ Mobile sharing works: your PC (.exe) saves to <code className="font-mono">IPKbizpro-Data/IPKbizpro_LiveData.json</code> and Android (.apk) saves to <code className="font-mono">Documents/IPKbizpro/IPKbizpro_LiveData.json</code>. Whenever internet is available, both connect to the server, merge changes automatically, and update each other&apos;s local folder.
            </p>
          </div>

          {/* Escrow Vault */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2"><KeyRound className="w-4 h-4 text-teal-700" /> Encrypted Escrow Vault</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input type="text" value={escrowLabel} onChange={(e) => setEscrowLabel(e.target.value)} placeholder="Vault label" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              <input type="password" value={escrowPass} onChange={(e) => setEscrowPass(e.target.value)} placeholder="Passphrase (min 6 chars)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              <button type="button" onClick={handleEscrowSave} className="rounded-lg bg-slate-900 dark:bg-teal-700 px-4 py-2 text-xs font-medium text-white">Encrypt & Lock Snapshot</button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.escrow.map((esc) => (
                <div key={esc.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{esc.label} · {esc.createdAt.slice(0, 10)} · {esc.recordCount} records</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {escrowUnlockId === esc.id ? (
                      <>
                        <input
                          type="password"
                          value={escrowUnlockPass}
                          onChange={(e) => setEscrowUnlockPass(e.target.value)}
                          placeholder="Passphrase"
                          className="w-32 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                        <button type="button" onClick={() => void handleEscrowRestore(esc.id, escrowUnlockPass)} className="rounded bg-teal-700 text-white px-2.5 py-1 text-[11px] font-medium">Unlock</button>
                        <button type="button" onClick={() => {setEscrowUnlockId(null); setEscrowUnlockPass('');}} className="text-slate-500 hover:underline">Cancel</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => {setEscrowUnlockId(esc.id); setEscrowUnlockPass('');}} className="text-teal-700 dark:text-teal-400 hover:underline">Decrypt & Restore</button>
                    )}
                    <button type="button" onClick={() => removeEscrowEntry(esc.id)} className="text-rose-600 hover:underline">Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                <th className="px-4 py-2.5 text-start">Time</th>
                <th className="px-4 py-2.5 text-start">Module</th>
                <th className="px-4 py-2.5 text-start">Action</th>
                <th className="px-4 py-2.5 text-start">Details</th>
                <th className="px-4 py-2.5 text-start">Actor / Role / Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.auditLogs.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No audit entries yet.</td></tr>
              ) : (
                data.auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2 font-mono text-slate-500">{l.createdAt.slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-4 py-2">{l.module}</td>
                    <td className="px-4 py-2 font-mono">{l.action}</td>
                    <td className="px-4 py-2">{l.details}</td>
                    <td className="px-4 py-2 text-slate-500">{l.actor} · {l.role} · {l.deviceName}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
