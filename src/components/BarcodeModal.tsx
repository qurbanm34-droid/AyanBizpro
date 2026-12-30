import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Camera, CameraOff, Download, Printer, RefreshCw, ScanBarcode, Upload, X, Check} from 'lucide-react';
import type {Product} from '../types/erp';
import {BarcodeSvg} from './BarcodeSvg';
import {generateEan13} from '../utils/ean13';
import {formatMoney} from '../utils/mathEval';

interface BarcodeDetectorInstance {
  detect: (source: ImageBitmapSource) => Promise<{rawValue: string; format?: string}[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: {formats?: string[]}): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
}

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1040;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // ignore audio errors
  }
}

function computeEan13CheckDigit(twelveDigits: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(twelveDigits[i]) || 0;
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

function buildPriceEncodedEan13(itemCodeSeed: string, price: number): string {
  const digits = itemCodeSeed.replace(/\D/g, '').slice(-5).padStart(5, '0');
  const priceDigits = String(Math.max(0, Math.round(price))).slice(-5).padStart(5, '0');
  const body = `20${digits}${priceDigits}`;
  return `${body}${computeEan13CheckDigit(body)}`;
}

interface BarcodeModalProps {
  initialTab?: 'scan' | 'generate';
  initialProductId?: string;
  products: Product[];
  currencySymbol: string;
  shopName: string;
  lang: 'en' | 'ur';
  onClose: () => void;
  onScanCode: (code: string) => void;
  onSaveGenerated?: (productId: string, barcode: string) => void;
}

export const BarcodeModal: React.FC<BarcodeModalProps> = ({
  initialTab = 'scan',
  initialProductId,
  products,
  currencySymbol,
  shopName,
  lang,
  onClose,
  onScanCode,
  onSaveGenerated,
}) => {
  const isUr = lang === 'ur';
  const [tab, setTab] = useState<'scan' | 'generate'>(initialTab);
  const initialProduct = initialProductId ? products.find((p) => p.id === initialProductId) : undefined;

  // Scanner state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [lastScanned, setLastScanned] = useState('');
  const [detectorSupported] = useState(() => typeof (window as unknown as {BarcodeDetector?: BarcodeDetectorConstructor}).BarcodeDetector !== 'undefined');

  // Generator state
  const [selectedProdId, setSelectedProdId] = useState(initialProduct?.id || '');
  const [genCode, setGenCode] = useState(() => initialProduct?.barcode || generateEan13());
  const [genLabel, setGenLabel] = useState(initialProduct?.name || '');
  const [genPrice, setGenPrice] = useState(initialProduct?.salePrice || 0);
  const [priceEncoded, setPriceEncoded] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const handleDetected = useCallback((rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    playBeep();
    try {
      navigator.vibrate?.(60);
    } catch {
      // ignore vibration errors
    }
    setLastScanned(clean);
    stopCamera();
    onScanCode(clean);
  }, [onScanCode, stopCamera]);

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        isUr
          ? 'اس براؤزر یا آلے میں کیمرا دستیاب نہیں ہے۔ نیچے دستی طور پر بارکوڈ درج کریں یا تصویر اپلوڈ کریں۔'
          : 'Camera is not available on this device/browser. Enter the code manually or upload a photo below.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: {ideal: 'environment'}},
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      const Ctor = (window as unknown as {BarcodeDetector?: BarcodeDetectorConstructor}).BarcodeDetector;
      if (!Ctor) {
        setCameraError(
          isUr
            ? 'کیمرا کھل گیا ہے لیکن اس ویب ویو میں براہِ راست بارکوڈ ریڈر دستیاب نہیں۔ ہارڈویئر اسکینر یا دستی کوڈ استعمال کریں۔'
            : 'Camera started, but live barcode detection is not supported in this browser. Use a hardware scanner or enter the code manually.',
        );
        return;
      }

      const detector = new Ctor({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'],
      });

      const scanFrame = async () => {
        if (!videoRef.current || !streamRef.current) return;
        if (videoRef.current.readyState >= 2) {
          try {
            const results = await detector.detect(videoRef.current);
            if (results.length > 0 && results[0].rawValue) {
              handleDetected(results[0].rawValue);
              return;
            }
          } catch {
            // keep scanning
          }
        }
        rafRef.current = requestAnimationFrame(() => {
          void scanFrame();
        });
      };

      rafRef.current = requestAnimationFrame(() => {
        void scanFrame();
      });
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `${isUr ? 'کیمرا اجازت میں مسئلہ: ' : 'Camera error: '}${err.message}`
          : isUr
            ? 'کیمرا کھولنے میں مسئلہ پیش آیا۔'
            : 'Could not open camera.',
      );
      stopCamera();
    }
  }, [handleDetected, isUr, stopCamera]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  useEffect(() => {
    if (tab !== 'scan') stopCamera();
  }, [tab, stopCamera]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');
    const Ctor = (window as unknown as {BarcodeDetector?: BarcodeDetectorConstructor}).BarcodeDetector;
    if (!Ctor) {
      setCameraError(
        isUr
          ? 'اس براؤزر میں تصویر سے بارکوڈ پڑھنے کی سہولت دستیاب نہیں۔ دستی کوڈ درج کریں۔'
          : 'Image barcode detection is not supported in this browser. Please enter the code manually.',
      );
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new Ctor({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'],
      });
      const found = await detector.detect(bitmap);
      bitmap.close?.();
      if (found.length > 0 && found[0].rawValue) {
        handleDetected(found[0].rawValue);
      } else {
        setCameraError(
          isUr
            ? 'تصویر میں کوئی بارکوڈ نہیں ملا۔ واضح تصویر کے ساتھ دوبارہ کوشش کریں۔'
            : 'No barcode detected in that image. Try a clearer photo.',
        );
      }
    } catch {
      setCameraError(isUr ? 'تصویر پڑھنے میں مسئلہ آیا۔' : 'Could not read image.');
    }
  };

  const handleSelectProduct = (prodId: string) => {
    setSelectedProdId(prodId);
    setSavedFlag(false);
    const p = products.find((x) => x.id === prodId);
    if (p) {
      setGenLabel(p.name);
      setGenPrice(p.salePrice);
      setGenCode(priceEncoded ? buildPriceEncodedEan13(p.sku || p.id, p.salePrice) : p.barcode || generateEan13());
    }
  };

  const handleRegenerate = () => {
    setSavedFlag(false);
    if (priceEncoded) {
      const p = products.find((x) => x.id === selectedProdId);
      setGenCode(buildPriceEncodedEan13(p?.sku || String(Math.floor(Math.random() * 99999)), genPrice));
    } else {
      setGenCode(generateEan13());
    }
  };

  const handleDownloadPng = () => {
    const svgEl = previewWrapRef.current?.querySelector('svg');
    if (!svgEl) return;
    const svgData = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([svgData], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const pad = 24;
      canvas.width = Math.max(360, img.width + pad * 2);
      canvas.height = img.height + 90;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(genLabel || shopName, canvas.width / 2, 26);
      ctx.drawImage(img, (canvas.width - img.width) / 2, 38);
      if (genPrice > 0) {
        ctx.font = 'bold 15px monospace';
        ctx.fillText(formatMoney(genPrice, currencySymbol), canvas.width / 2, img.height + 64);
      }
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `barcode_${genCode.replace(/[^a-zA-Z0-9_-]/g, '')}.png`;
      a.click();
    };
    img.src = url;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto">
      <div className="print-sheet w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4 my-auto">
        <div className="no-print flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setTab('scan')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'scan' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              {isUr ? 'بارکوڈ اسکین' : 'Scan Barcode'}
            </button>
            <button
              type="button"
              onClick={() => setTab('generate')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'generate' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isUr ? 'بارکوڈ بنائیں' : 'Generate Barcode'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label={isUr ? 'بند کریں' : 'Close'}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'scan' ? (
          <div className="space-y-3">
            <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950 aspect-video flex items-center justify-center">
              <video ref={videoRef} playsInline muted className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`} />
              {!cameraActive ? (
                <div className="p-6 text-center space-y-2">
                  <ScanBarcode className="w-10 h-10 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-300">
                    {isUr
                      ? 'بارکوڈ اسکین کرنے کے لیے کیمرا آن کریں یا تصویر منتخب کریں'
                      : 'Start the camera to scan a barcode, or upload a photo'}
                  </p>
                  {!detectorSupported && (
                    <p className="text-[11px] text-amber-300">
                      {isUr
                        ? 'نوٹ: آپ ہارڈویئر اسکینر یا نیچے دستی کوڈ بھی استعمال کر سکتے ہیں۔'
                        : 'Tip: You can also use a hardware scanner or type the code below.'}
                    </p>
                  )}
                </div>
              ) : (
                <div className="pointer-events-none absolute inset-x-8 top-1/2 -translate-y-1/2 h-24 border-2 border-teal-400/90 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
              )}
            </div>

            {cameraError && (
              <p className="text-xs rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 px-3 py-2">
                {cameraError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold"
                >
                  <Camera className="w-4 h-4" />
                  {isUr ? 'کیمرا شروع کریں' : 'Start Camera'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold"
                >
                  <CameraOff className="w-4 h-4" />
                  {isUr ? 'کیمرا بند کریں' : 'Stop Camera'}
                </button>
              )}
              <label className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="w-3.5 h-3.5" />
                {isUr ? 'تصویر سے اسکین' : 'Scan Photo'}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleImageUpload(e)} />
              </label>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualCode.trim()) return;
                handleDetected(manualCode);
                setManualCode('');
              }}
              className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
            >
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                autoFocus
                placeholder={isUr ? 'بارکوڈ نمبر درج کریں یا ہارڈویئر اسکینر سے اسکین کریں...' : 'Type barcode or scan with USB/Bluetooth scanner...'}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 dark:bg-teal-700 text-white px-4 py-2 text-xs font-semibold whitespace-nowrap"
              >
                {isUr ? 'استعمال کریں' : 'Use Code'}
              </button>
            </form>

            {lastScanned && (
              <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                {isUr ? 'آخری اسکین شدہ کوڈ' : 'Last scanned'}: {lastScanned}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="no-print space-y-2.5">
              <select
                value={selectedProdId}
                onChange={(e) => handleSelectProduct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">{isUr ? 'موجودہ پروڈکٹ منتخب کریں (اختیاری)' : 'Pick existing product (optional)'}</option>
                {products.filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.barcode || p.sku})
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={genLabel}
                  onChange={(e) => setGenLabel(e.target.value)}
                  placeholder={isUr ? 'پروڈکٹ نام / لیبل' : 'Product Name / Label'}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min={0}
                  value={genPrice || ''}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 0;
                    setGenPrice(val);
                    if (priceEncoded) {
                      const p = products.find((x) => x.id === selectedProdId);
                      setGenCode(buildPriceEncodedEan13(p?.sku || genCode.slice(2, 7) || '10001', val));
                    }
                  }}
                  placeholder={isUr ? `قیمت (${currencySymbol})` : `Price (${currencySymbol})`}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={genCode}
                  onChange={(e) => {
                    setGenCode(e.target.value);
                    setSavedFlag(false);
                  }}
                  placeholder="EAN-13 / Code-128"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={handleRegenerate}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {isUr ? 'نیا بنائیں' : 'Generate'}
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={priceEncoded}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPriceEncoded(checked);
                    setSavedFlag(false);
                    if (checked) {
                      const p = products.find((x) => x.id === selectedProdId);
                      setGenCode(buildPriceEncodedEan13(p?.sku || genCode, genPrice));
                    } else {
                      setGenCode(generateEan13());
                    }
                  }}
                  className="accent-teal-700"
                />
                {isUr ? 'قیمت شامل کریں (EAN-13 پرائس بارکوڈ)' : 'Include price inside barcode (Price-Encoded EAN-13)'}
              </label>
            </div>

            <div
              ref={previewWrapRef}
              className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white text-slate-900 p-5 flex flex-col items-center justify-center gap-1.5"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{shopName}</p>
              {genLabel && <p className="text-sm font-bold text-slate-900 text-center">{genLabel}</p>}
              <BarcodeSvg value={genCode || '0000000000000'} height={54} width={1.8} fontSize={12} />
              {genPrice > 0 && <p className="text-sm font-mono font-bold text-slate-900">{formatMoney(genPrice, currencySymbol)}</p>}
            </div>

            <div className="no-print flex flex-wrap gap-2 justify-end">
              {selectedProdId && onSaveGenerated && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveGenerated(selectedProdId, genCode.trim());
                    setSavedFlag(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savedFlag
                    ? isUr ? 'محفوظ ہو گیا' : 'Saved'
                    : isUr ? 'پروڈکٹ میں محفوظ کریں' : 'Save to Product'}
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadPng}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                {isUr ? 'ڈاؤنلوڈ PNG' : 'Download PNG'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                {isUr ? 'پرنٹ کریں' : 'Print'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
