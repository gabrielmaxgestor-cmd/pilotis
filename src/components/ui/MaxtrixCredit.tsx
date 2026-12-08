import { MessageCircle } from 'lucide-react';
import maxtrixLogo from '../../assets/maxtrix-logo.png';

const INSTAGRAM_URL = 'https://www.instagram.com/amaxtrix/';
const INSTAGRAM_HANDLE = '@amaxtrix';
const WHATSAPP_URL = 'https://wa.me/5524998360773';
const WHATSAPP_LABEL = '(24) 99836-0773';

function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

const linkClass =
  'inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-white/20 px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:border-[#00FF66] hover:text-[#00FF66] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00FF66]';

/**
 * Assinatura da Maxtrix, a empresa que construiu o sistema.
 * Cartão escuro, legível tanto sobre fundos claros quanto escuros.
 */
export function MaxtrixCredit({ className = '' }: { className?: string }) {
  return (
    <aside
      aria-label="Sistema construído pela Maxtrix"
      className={`no-print flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-[#00FF66]/25 bg-[#0D1117] px-5 py-4 text-white ${className}`}
    >
      <img
        src={maxtrixLogo}
        alt="Maxtrix · Soluções digitais para negócios"
        className="h-14 w-auto shrink-0"
        width={114}
        height={56}
      />
      <div className="min-w-[180px] flex-1">
        <p className="text-sm font-semibold leading-tight">
          Construído por <span className="text-[#00FF66]">Maxtrix</span>
        </p>
        <p className="mt-0.5 text-xs leading-snug text-[#A8B0BF]">
          Soluções digitais para negócios.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
          <InstagramIcon className="h-4 w-4" />
          {INSTAGRAM_HANDLE}
        </a>
        <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          WhatsApp {WHATSAPP_LABEL}
        </a>
      </div>
    </aside>
  );
}
