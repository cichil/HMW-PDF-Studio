import React, { useEffect, useState } from 'react';
import type { PdfFormField, RotationAngle, VirtualPage } from '@/types/pdf';
import { getPageFormFields } from '@/lib/pdfLoader';
import { pdfRectToVisualBox } from '@/lib/coordinates';
import { useDocumentStore } from '@/store/useDocumentStore';

interface FormFieldsLayerProps {
  page: VirtualPage;
  effectiveRotation: RotationAngle;
  interactive: boolean;
}

export const FormFieldsLayer: React.FC<FormFieldsLayerProps> = ({
  page,
  effectiveRotation,
  interactive,
}) => {
  const [fields, setFields] = useState<PdfFormField[]>([]);
  const setFormFieldValue = useDocumentStore((s) => s.setFormFieldValue);

  useEffect(() => {
    let alive = true;
    getPageFormFields(page.sourceDocId, page.sourcePageIndex).then((list) => {
      if (alive) setFields(list);
    });
    return () => {
      alive = false;
    };
  }, [page.sourceDocId, page.sourcePageIndex]);

  if (fields.length === 0) return null;

  const geom = {
    widthPt: page.widthPt,
    heightPt: page.heightPt,
    cropXPt: page.cropXPt,
    cropYPt: page.cropYPt,
  };

  return (
    <div className={`form-fields-layer ${interactive ? 'interactive' : ''}`}>
      {fields.map((field) => {
        const box = pdfRectToVisualBox(field.rectPt, geom, effectiveRotation);
        const currentVal = page.formValues[field.fieldName] ?? field.defaultValue;

        const style: React.CSSProperties = {
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${Math.max(0.012, box.width) * 100}%`,
          height: `${Math.max(0.014, box.height) * 100}%`,
          pointerEvents: interactive ? 'auto' : 'none',
        };

        if (field.fieldType === 'checkbox') {
          return (
            <div key={field.id} className="pdf-form-widget" style={style}>
              <input
                type="checkbox"
                className="pdf-form-check"
                checked={Boolean(currentVal)}
                disabled={field.readOnly}
                title={field.fieldName}
                onChange={(e) =>
                  setFormFieldValue(page.id, field.fieldName, e.target.checked)
                }
              />
            </div>
          );
        }

        if (field.fieldType === 'radio') {
          const optionVal = field.radioValue ?? field.id;
          return (
            <div key={field.id} className="pdf-form-widget" style={style}>
              <input
                type="radio"
                className="pdf-form-check"
                name={`${page.id}_${field.fieldName}`}
                checked={String(currentVal) === optionVal}
                disabled={field.readOnly}
                title={`${field.fieldName}: ${optionVal}`}
                onChange={() =>
                  setFormFieldValue(page.id, field.fieldName, optionVal)
                }
              />
            </div>
          );
        }

        if (field.fieldType === 'select') {
          return (
            <div key={field.id} className="pdf-form-widget" style={style}>
              <select
                className="pdf-form-select"
                value={String(currentVal ?? '')}
                disabled={field.readOnly}
                title={field.fieldName}
                onChange={(e) =>
                  setFormFieldValue(page.id, field.fieldName, e.target.value)
                }
              >
                <option value="">-- Pilih --</option>
                {(field.options ?? []).map((opt) => (
                  <option key={opt.exportValue} value={opt.exportValue}>
                    {opt.displayValue}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        if (field.multiLine) {
          return (
            <div key={field.id} className="pdf-form-widget" style={style}>
              <textarea
                className="pdf-form-textarea"
                value={String(currentVal ?? '')}
                readOnly={field.readOnly}
                placeholder={field.fieldName}
                title={field.fieldName}
                onChange={(e) =>
                  setFormFieldValue(page.id, field.fieldName, e.target.value)
                }
              />
            </div>
          );
        }

        return (
          <div key={field.id} className="pdf-form-widget" style={style}>
            <input
              type="text"
              className="pdf-form-input"
              value={String(currentVal ?? '')}
              readOnly={field.readOnly}
              placeholder={field.fieldName}
              title={field.fieldName}
              onChange={(e) =>
                setFormFieldValue(page.id, field.fieldName, e.target.value)
              }
            />
          </div>
        );
      })}
    </div>
  );
};
