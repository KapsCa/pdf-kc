import type { ReactElement } from 'react';
import type { Annot } from '@shared/types';
import { Icon } from './Icon';
import { useStore, type StyleOptions } from '../store';

const PALETTE = ['#e03131', '#f08c00', '#ffd43b', '#2f9e44', '#1971c2', '#7048e8', '#111827', '#ffffff'];
const WIDTHS = [1, 2, 3, 5, 8];
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

const KIND_LABELS: Record<Annot['kind'], string> = {
  highlight: 'Resaltado',
  underline: 'Subrayado',
  strikeout: 'Tachado',
  text: 'Texto',
  note: 'Nota',
  ink: 'Trazo libre',
  shape: 'Forma',
  image: 'Imagen',
  redact: 'Redacción'
};

function withCurrent(values: number[], current: number): number[] {
  if (values.includes(current)) return values;
  return [...values, current].sort((a, b) => a - b);
}

function Palette({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
}): ReactElement {
  const normalized = value.toLowerCase();
  return (
    <div className="prop-group">
      <span className="prop-label">{label}</span>
      <div className="swatches">
        {PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            className={`swatch${normalized === c.toLowerCase() ? ' active' : ''}`}
            style={{ background: c }}
            title={c}
            aria-label={c}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
    </div>
  );
}

function WidthChips({
  label,
  value,
  values,
  onChange
}: {
  label: string;
  value: number;
  values: number[];
  onChange: (width: number) => void;
}): ReactElement {
  return (
    <div className="prop-group">
      <span className="prop-label">{label}</span>
      <div className="chips">
        {withCurrent(values, value).map((w) => (
          <button
            key={w}
            type="button"
            className={`chip${value === w ? ' active' : ''}`}
            onClick={() => onChange(w)}
          >
            {w}
          </button>
        ))}
      </div>
    </div>
  );
}

type TextStyleKey = 'bold' | 'italic' | 'underline' | 'strike';

const TEXT_STYLE_FIELD: Record<TextStyleKey, 'textBold' | 'textItalic' | 'textUnderline' | 'textStrike'> = {
  bold: 'textBold',
  italic: 'textItalic',
  underline: 'textUnderline',
  strike: 'textStrike'
};

function TextStyleChips({
  values,
  onChange
}: {
  values: Record<TextStyleKey, boolean>;
  onChange: (key: TextStyleKey) => void;
}): ReactElement {
  return (
    <div className="prop-group">
      <span className="prop-label">Estilo</span>
      <div className="chips" role="group" aria-label="Estilo de texto">
        <button
          type="button"
          className={`chip${values.bold ? ' active' : ''}`}
          title="Negrita"
          aria-label="Negrita"
          aria-pressed={values.bold}
          style={{ fontWeight: 700 }}
          onClick={() => onChange('bold')}
        >
          N
        </button>
        <button
          type="button"
          className={`chip${values.italic ? ' active' : ''}`}
          title="Cursiva"
          aria-label="Cursiva"
          aria-pressed={values.italic}
          style={{ fontStyle: 'italic' }}
          onClick={() => onChange('italic')}
        >
          I
        </button>
        <button
          type="button"
          className={`chip${values.underline ? ' active' : ''}`}
          title="Subrayado"
          aria-label="Subrayado"
          aria-pressed={values.underline}
          style={{ textDecoration: 'underline' }}
          onClick={() => onChange('underline')}
        >
          U
        </button>
        <button
          type="button"
          className={`chip${values.strike ? ' active' : ''}`}
          title="Tachado"
          aria-label="Tachado"
          aria-pressed={values.strike}
          style={{ textDecoration: 'line-through' }}
          onClick={() => onChange('strike')}
        >
          S
        </button>
      </div>
    </div>
  );
}

function FontSizeSelect({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (size: number) => void;
}): ReactElement {
  return (
    <div className="prop-group">
      <span className="prop-label">{label}</span>
      <select
        className="prop-input"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {withCurrent(FONT_SIZES, value).map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PropertiesBar(): ReactElement {
  const annots = useStore((s) => s.annots);
  const selectedId = useStore((s) => s.selectedId);
  const tool = useStore((s) => s.tool);
  const style = useStore((s) => s.style);
  const updateAnnot = useStore((s) => s.updateAnnot);
  const duplicateAnnot = useStore((s) => s.duplicateAnnot);
  const removeAnnot = useStore((s) => s.removeAnnot);
  const setStyle = useStore((s) => s.setStyle);

  const selected = selectedId ? annots.find((a) => a.id === selectedId) ?? null : null;

  if (selected) {
    const patch = (p: Record<string, unknown>): void => updateAnnot(selected.id, p as Partial<Annot>);
    return (
      <div className="properties-bar">
        <span className="prop-kind">{KIND_LABELS[selected.kind]}</span>

        {(selected.kind === 'highlight' || selected.kind === 'underline' || selected.kind === 'strikeout') && (
          <Palette
            label="Color"
            value={selected.color}
            onChange={(c) => patch({ color: c })}
          />
        )}

        {selected.kind === 'text' && (
          <>
            <Palette label="Color de texto" value={selected.color} onChange={(c) => patch({ color: c })} />
            <FontSizeSelect
              label="Tamaño"
              value={selected.fontSize}
              onChange={(size) => patch({ fontSize: Math.min(72, Math.max(8, size)) })}
            />
            <TextStyleChips
              values={{
                bold: !!selected.bold,
                italic: !!selected.italic,
                underline: !!selected.underline,
                strike: !!selected.strike
              }}
              onChange={(key) => patch({ [key]: !selected[key] })}
            />
            <label className="prop-check">
              <input
                type="checkbox"
                checked={selected.useBg}
                onChange={(e) => patch({ useBg: e.target.checked })}
              />
              Fondo
            </label>
          </>
        )}

        {selected.kind === 'note' && (
          <Palette label="Color" value={selected.color} onChange={(c) => patch({ color: c })} />
        )}

        {selected.kind === 'ink' && (
          <>
            <Palette label="Color" value={selected.color} onChange={(c) => patch({ color: c })} />
            <WidthChips
              label="Grosor"
              value={selected.width}
              values={WIDTHS}
              onChange={(w) => patch({ width: w })}
            />
          </>
        )}

        {selected.kind === 'shape' && (
          <>
            <Palette label="Color" value={selected.color} onChange={(c) => patch({ color: c })} />
            <WidthChips
              label="Grosor"
              value={selected.width}
              values={WIDTHS}
              onChange={(w) => patch({ width: w })}
            />
            {(selected.shape === 'rect' || selected.shape === 'ellipse') && (
              <>
                <label className="prop-check">
                  <input
                    type="checkbox"
                    checked={!!selected.fill}
                    onChange={(e) => patch({ fill: e.target.checked ? style.fill : undefined })}
                  />
                  Relleno
                </label>
                {selected.fill ? (
                  <Palette label="Color de relleno" value={selected.fill} onChange={(c) => patch({ fill: c })} />
                ) : null}
              </>
            )}
          </>
        )}

        {selected.kind === 'redact' && (
          <Palette
            label="Color"
            value={selected.fill ?? '#000000'}
            onChange={(c) => patch({ fill: c })}
          />
        )}

        <span className="prop-spacer" />
        <button type="button" className="btn" onClick={() => duplicateAnnot(selected.id)}>
          <Icon name="duplicate" size={13} />
          Duplicar
        </button>
        <button type="button" className="btn danger" onClick={() => removeAnnot(selected.id)}>
          <Icon name="trash" size={13} />
          Eliminar
        </button>
      </div>
    );
  }

  const updateStyle = (p: Partial<StyleOptions>): void => setStyle(p);

  return (
    <div className="properties-bar">
      {tool === 'text' && (
        <>
          <Palette label="Color de texto" value={style.textColor} onChange={(c) => updateStyle({ textColor: c })} />
          <FontSizeSelect
            label="Tamaño"
            value={style.fontSize}
            onChange={(size) => updateStyle({ fontSize: Math.min(72, Math.max(8, size)) })}
          />
          <TextStyleChips
            values={{
              bold: style.textBold,
              italic: style.textItalic,
              underline: style.textUnderline,
              strike: style.textStrike
            }}
            onChange={(key) => {
              const field = TEXT_STYLE_FIELD[key];
              updateStyle({ [field]: !style[field] } as Partial<StyleOptions>);
            }}
          />
        </>
      )}

      {tool === 'note' && (
        <Palette
          label="Color"
          value={style.fill}
          onChange={(c) => updateStyle({ fill: c, color: c })}
        />
      )}

      {(tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow') && (
        <>
          <Palette label="Color" value={style.color} onChange={(c) => updateStyle({ color: c })} />
          <WidthChips
            label="Grosor"
            value={style.strokeWidth}
            values={WIDTHS}
            onChange={(w) => updateStyle({ strokeWidth: w })}
          />
          {(tool === 'rect' || tool === 'ellipse') && (
            <>
              <label className="prop-check">
                <input
                  type="checkbox"
                  checked={style.fillEnabled}
                  onChange={(e) => updateStyle({ fillEnabled: e.target.checked })}
                />
                Relleno
              </label>
              {style.fillEnabled ? (
                <>
                  <Palette label="Relleno" value={style.fill} onChange={(c) => updateStyle({ fill: c })} />
                  <div className="prop-group">
                    <span className="prop-label">Opacidad</span>
                    <input
                      type="range"
                      className="prop-range"
                      min={0.1}
                      max={1}
                      step={0.1}
                      value={style.opacity}
                      onChange={(e) => updateStyle({ opacity: Number(e.target.value) })}
                    />
                    <span className="prop-value">{Math.round(style.opacity * 100)}%</span>
                  </div>
                </>
              ) : null}
            </>
          )}
        </>
      )}

      {tool === 'redact' && (
        <Palette label="Relleno" value={style.fill} onChange={(c) => updateStyle({ fill: c })} />
      )}

      {tool === 'ink' && (
        <>
          <Palette label="Color" value={style.color} onChange={(c) => updateStyle({ color: c })} />
          <WidthChips
            label="Grosor"
            value={style.inkWidth}
            values={WIDTHS}
            onChange={(w) => updateStyle({ inkWidth: w })}
          />
        </>
      )}

      {(tool === 'select' || tool === 'pan') && (
        <span className="prop-hint">
          Seleccioná texto para resaltar, subrayar o tachar · doble clic para editar una nota o texto · Supr para borrar
        </span>
      )}
    </div>
  );
}
