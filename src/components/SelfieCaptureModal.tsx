import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, MapPin, ShieldCheck, X } from 'lucide-react';
import { ATTENDANCE_SLOT_LABELS, type AttendanceSlot } from '../shared/types';
import { LIVE_MODE } from './AuthScreen';

type CameraProblem = 'denied' | 'nocamera' | 'busy' | 'insecure' | 'unsupported' | 'error';

const CAMERA_PROBLEM_TEXT: Record<CameraProblem, { title: string; help: string }> = {
  denied: {
    title: 'Chưa cấp quyền Camera',
    help: 'Bấm biểu tượng ổ khóa/camera cạnh thanh địa chỉ → Cho phép Camera, rồi bấm "Thử lại". Nếu đã cài app ra màn hình chính: Cài đặt điện thoại → Chrome/Safari → Camera → Cho phép.',
  },
  nocamera: { title: 'Không tìm thấy camera', help: 'Thiết bị không có camera phù hợp. Dùng nút "Chụp bằng camera máy" bên dưới.' },
  busy: { title: 'Camera đang được app khác sử dụng', help: 'Đóng các app đang dùng camera (Zalo, Facebook, quay phim…) rồi bấm "Thử lại".' },
  insecure: { title: 'Trang chưa an toàn (cần HTTPS)', help: 'Hãy mở app bằng địa chỉ https://. Hoặc dùng nút "Chụp bằng camera máy".' },
  unsupported: { title: 'Trình duyệt không hỗ trợ mở camera trực tiếp', help: 'Dùng nút "Chụp bằng camera máy" bên dưới, hoặc mở bằng Chrome/Safari bản mới.' },
  error: { title: 'Không mở được camera', help: 'Bấm "Thử lại", hoặc dùng nút "Chụp bằng camera máy" bên dưới.' },
};

interface SelfieCaptureModalProps {
  workerName: string;
  siteCode: string;
  slot: AttendanceSlot;
  timeStr: string;
  dateStr: string;
  lat: number;
  lng: number;
  zoneLabel: string;
  offlineMode: boolean;
  onClose: () => void;
  onConfirm: (selfieDataUrl: string, note: string) => void;
}

export function playAttendanceChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 350);
  } catch {
    // Ignore audio context restrictions
  }
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate(40);
    }
  } catch {
    // Ignore unsupported vibrate
  }
}

/** Vẽ nguồn ảnh/video vào canvas theo kiểu "cover" (cắt giữa, giữ tỉ lệ, không méo). */
function drawCover(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  sw: number,
  sh: number,
  dw: number,
  dh: number
) {
  const scale = Math.max(dw / sw, dh / sh);
  const cw = dw / scale;
  const ch = dh / scale;
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, dw, dh);
}

function createStampedVerificationPhoto(params: {
  video?: HTMLVideoElement | null;
  image?: HTMLImageElement | null;
  workerName: string;
  siteCode: string;
  slotLabel: string;
  dateStr: string;
  timeStr: string;
  lat: number;
  lng: number;
  zoneLabel: string;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (params.image && params.image.naturalWidth > 0) {
    drawCover(ctx, params.image, params.image.naturalWidth, params.image.naturalHeight, canvas.width, canvas.height);
  } else if (params.video && params.video.videoWidth > 0 && params.video.videoHeight > 0) {
    drawCover(ctx, params.video, params.video.videoWidth, params.video.videoHeight, canvas.width, canvas.height);
  } else {
    // Crisp field verification card fallback when device has no camera
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, '#0B4A7D');
    grad.addColorStop(1, '#1E293B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle geometric construction grid
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let x = 30; x < canvas.width; x += 30) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 30; y < canvas.height; y += 30) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Worker silhouette badge
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.arc(240, 128, 52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const initials = params.workerName
      .trim()
      .split(/\s+/)
      .slice(-2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
    ctx.fillText(initials || 'CN', 240, 138);

    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText('Ảnh xác nhận hiện trường · Công trường ảo', 240, 212);
  }

  // Bottom dark verification watermark strip
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(0, canvas.height - 92, canvas.width, 92);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText(`${params.workerName} · ${params.siteCode}`, 16, canvas.height - 64);

  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 13px monospace';
  ctx.fillText(`${params.slotLabel} | ${params.dateStr} ${params.timeStr}`, 16, canvas.height - 40);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 12px monospace';
  ctx.fillText(
    `GPS: ${params.lat.toFixed(6)}, ${params.lng.toFixed(6)} · ${params.zoneLabel}`,
    16,
    canvas.height - 18
  );

  return canvas.toDataURL('image/jpeg', 0.78);
}

export const SelfieCaptureModal: React.FC<SelfieCaptureModalProps> = ({
  workerName,
  siteCode,
  slot,
  timeStr,
  dateStr,
  lat,
  lng,
  zoneLabel,
  offlineMode,
  onClose,
  onConfirm,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraState, setCameraState] = useState<'loading' | 'ready' | CameraProblem>('loading');
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [retryNonce, setRetryNonce] = useState(0);
  const [photo, setPhoto] = useState<{ img: HTMLImageElement; url: string } | null>(null);
  const [note, setNote] = useState('');

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    const startCamera = async () => {
      setCameraState('loading');
      if (!window.isSecureContext) {
        setCameraState('insecure');
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('unsupported');
        return;
      }
      try {
        stopStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        // Thẻ <video> luôn có mặt trong DOM nên gắn luồng được ngay (lỗi cũ: video chưa tồn tại → màn hình đen).
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setCameraState('ready');
      } catch (err) {
        if (!active) return;
        const name = (err as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          setCameraState('denied');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
          setCameraState('nocamera');
        } else if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
          setCameraState('busy');
        } else {
          setCameraState('error');
        }
      }
    };
    void startCamera();

    return () => {
      active = false;
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing, retryNonce]);

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo]
  );

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setPhoto({ img, url });
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const cameraReady = cameraState === 'ready';
  // Bản dịch vụ thật bắt buộc có ảnh thật; bản demo cho phép xác nhận nhanh không ảnh.
  const hasPhotoSource = Boolean(photo) || cameraReady;
  const canConfirm = LIVE_MODE ? hasPhotoSource : true;

  const handleCaptureAndConfirm = () => {
    if (!canConfirm) return;
    const dataUrl = createStampedVerificationPhoto({
      video: photo ? null : cameraReady ? videoRef.current : null,
      image: photo?.img || null,
      workerName,
      siteCode,
      slotLabel: ATTENDANCE_SLOT_LABELS[slot],
      dateStr,
      timeStr,
      lat,
      lng,
      zoneLabel,
    });
    playAttendanceChime();
    onConfirm(dataUrl, note.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="selfie-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 id="selfie-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
              Xác nhận chấm công · {ATTENDANCE_SLOT_LABELS[slot]}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {dateStr} · {timeStr} {offlineMode ? '(Lưu hàng đợi offline)' : '(Ghi nhận ngay)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chụp ảnh chấm công"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Camera preview or field card */}
          <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 aspect-[4/3] flex items-center justify-center">
            {/* Luôn giữ thẻ video trong DOM để gắn luồng camera được ngay */}
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className={`w-full h-full object-cover ${cameraReady && !photo ? '' : 'hidden'} ${
                facing === 'user' ? '-scale-x-100' : ''
              }`}
            />
            {photo && (
              <img src={photo.url} alt="Ảnh vừa chụp" className="absolute inset-0 w-full h-full object-cover" />
            )}
            {!photo && !cameraReady && (
              <div className="p-5 text-center text-white space-y-2">
                <Camera className="w-10 h-10 mx-auto text-sky-300" />
                {cameraState === 'loading' ? (
                  <p className="text-sm font-semibold">Đang mở camera...</p>
                ) : (
                  <>
                    <p className="text-sm font-semibold">{CAMERA_PROBLEM_TEXT[cameraState].title}</p>
                    <p className="text-xs text-slate-300">{CAMERA_PROBLEM_TEXT[cameraState].help}</p>
                    {!LIVE_MODE && (
                      <p className="text-xs text-slate-400">Bản demo: vẫn có thể xác nhận nhanh không cần ảnh.</p>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="absolute bottom-2 left-2 right-2 px-3 py-2 rounded-lg bg-slate-950/75 text-white text-[11px] font-mono tabular-nums flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 truncate">
                <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                {lat.toFixed(5)}, {lng.toFixed(5)}
              </span>
              <span className="text-emerald-300 shrink-0">{zoneLabel}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="user"
              className="hidden"
              onChange={handleFilePicked}
              data-testid="selfie-file-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2"
            >
              <Camera className="w-4 h-4" />
              {photo ? 'Chụp lại bằng camera máy' : 'Chụp bằng camera máy'}
            </button>
            {photo ? (
              <button
                type="button"
                onClick={() => setPhoto(null)}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Dùng camera trực tiếp
              </button>
            ) : (
              <>
                {cameraState !== 'loading' && !cameraReady && (
                  <button
                    type="button"
                    onClick={() => setRetryNonce((n) => n + 1)}
                    className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Thử lại
                  </button>
                )}
                {cameraReady && (
                  <button
                    type="button"
                    onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
                    className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Đổi camera trước/sau
                  </button>
                )}
              </>
            )}
          </div>

          <div>
            <label
              htmlFor="selfie-note"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Ghi chú hiện trường (tùy chọn)
            </label>
            <input
              id="selfie-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ví dụ: Vào ca tại cổng B, tổ Cốp pha 1..."
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Ảnh chấm công chỉ lưu nội bộ công trình trong thời hạn quy định và có chữ ký chống sửa.
            </span>
          </div>

          <button
            type="button"
            data-testid="confirm-selfie-punch-btn"
            onClick={handleCaptureAndConfirm}
            disabled={!canConfirm}
            className="w-full h-14 rounded-xl bg-emerald-700 text-white text-base font-bold hover:bg-emerald-800 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-400 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>
              {!canConfirm
                ? 'Cần ảnh để chấm công'
                : offlineMode
                ? 'Chụp & Lưu hàng đợi Offline'
                : 'Chụp ảnh & Xác nhận chấm công'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
