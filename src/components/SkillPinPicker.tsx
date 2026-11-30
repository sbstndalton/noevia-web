import { useT } from '../shared/i18n';
import type { SkillPinOption } from '../shared/skill-pin-options';

/** A plain labelled select: "Automatic" keeps the existing automatic matching. Hidden with nothing to pin. */
export function SkillPinSelect({ options, value, onChange, disabled }: {
  options: SkillPinOption[]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const t = useT();
  if (!options.length) return null;
  return (
    <label className="skill-pin" title={t('skillPin.title')}>
      <span className="skill-pin-label">{t('skillPin.label')}</span>
      <select className="skill-pin-select" aria-label={t('skillPin.aria')} value={value} disabled={disabled}
        onChange={event => onChange(event.target.value)}>
        <option value="">{t('skillPin.automatic')}</option>
        {options.map(option => <option key={option.value} value={option.value} title={option.title}>{option.label}</option>)}
      </select>
    </label>
  );
}
