import type { CompanySettings } from '../../types/pilotis';

export function CompanyPdfHeader({
  settings,
  subtitle,
}: {
  settings: CompanySettings | null;
  subtitle: string;
}) {
  const companyName = settings?.companyName || 'Pilotis Soluções Construtivas';
  const detailParts = [
    settings?.cnpj ? `CNPJ ${settings.cnpj}` : '',
    settings?.city || '',
    settings?.phone || '',
    settings?.email || '',
  ].filter(Boolean);

  return (
    <div
      className="flex items-center justify-between gap-4 pb-4 border-b-2"
      style={{ borderBottomColor: '#002D18' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <img src="/pilotis-verde.svg" alt="Pilotis" width="72" height="71" className="w-[72px] h-auto shrink-0" />
        <div className="min-w-0">
          <strong className="block text-base font-bold text-[#14181F] break-words">
            {companyName}
          </strong>
          <span className="block text-xs text-[#5B6472]">{subtitle}</span>
          {detailParts.length > 0 && (
            <span className="block text-[11px] text-[#5B6472] mt-0.5 break-words">
              {detailParts.join(' · ')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
