import { useState } from 'react';
import { Star } from 'lucide-react';
import { useT } from '../i18n';
import './Stars.css';

/** Средняя оценка: ★ 4.3 (12) */
export function RatingChip({ avg, count }: { avg: number; count: number }) {
  const t = useT();
  return (
    <span className="chip rating-chip" title={t.p('plural.ratings', count)}>
      <Star className={count ? 'filled' : ''} /> {count ? avg.toFixed(1) : '—'} <i>({count})</i>
    </span>
  );
}

/** Поставить оценку 1–5. Повторный клик по своей оценке — убрать её */
export function StarInput({ value, onRate, disabled }: { value?: number; onRate(v: number): void; disabled?: boolean }) {
  const t = useT();
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <div className="star-input" role="radiogroup" aria-label={t('rating.yours')} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} disabled={disabled}
          aria-label={t('rating.stars', { n })} title={t('rating.stars', { n })}
          className={n <= shown ? 'on' : ''}
          onMouseEnter={() => setHover(n)} onFocus={() => setHover(n)} onBlur={() => setHover(0)}
          onClick={() => onRate(value === n ? 0 : n)}>
          <Star />
        </button>
      ))}
    </div>
  );
}
