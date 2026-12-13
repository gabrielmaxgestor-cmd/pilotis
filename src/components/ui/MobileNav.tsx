import { Menu } from 'lucide-react';
import { SearchButton } from './GlobalSearch';


export function MobileTopBar({
  title,
  onGoHome,
  onGoMore,
  onSearch,
}: {
  title: string;
  onGoHome: () => void;
  onGoMore: () => void;
  onSearch?: () => void;
}) {
  return (
    <header className="md:hidden sticky top-0 z-30 bg-sidebar text-white pilotis-dark-focus border-b border-[#164532] px-4 h-[64px] flex items-center justify-between gap-3 no-print">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onGoHome}
          aria-label="Ir para o início"
          className="w-12 h-12 grid place-items-center shrink-0 cursor-pointer"
        >
          <img src="/pilotis-branco.svg" alt="" width="48" height="47" />
        </button>
        <span className="text-[17px] font-bold text-white truncate">
          {title}
        </span>
      </div>

      {onSearch && <SearchButton mobile onClick={onSearch} />}
      <button
        type="button"
        onClick={onGoMore}
        aria-label="Abrir navegação"
        title="Pilotis · acesso da empresa"
        className="min-w-[44px] min-h-[44px] flex items-center justify-end cursor-pointer shrink-0"
      >
        <Menu size={22} aria-hidden="true" />
      </button>
    </header>
  );
}
