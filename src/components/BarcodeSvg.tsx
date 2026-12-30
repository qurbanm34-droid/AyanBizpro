import React, {useEffect, useRef} from 'react';
import JsBarcode from 'jsbarcode';
import {isValidEan13} from '../utils/ean13';

export const BarcodeSvg: React.FC<{
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
  fontSize?: number;
  className?: string;
}> = ({value, height = 34, width = 1.4, displayValue = true, fontSize = 10, className = ''}) => {
  const ref = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!ref.current || !value) return;
    const clean = value.trim();
    const useEan = isValidEan13(clean);
    try {
      JsBarcode(ref.current, clean, {
        format: useEan ? 'EAN13' : 'CODE128',
        width,
        height,
        displayValue,
        fontSize,
        margin: 2,
        background: '#ffffff',
        lineColor: '#000000',
      });
    } catch {
      try {
        JsBarcode(ref.current, clean, {
          format: 'CODE128',
          width,
          height,
          displayValue,
          fontSize,
          margin: 2,
          background: '#ffffff',
          lineColor: '#000000',
        });
      } catch {
        // leave empty if unrenderable
      }
    }
  }, [value, height, width, displayValue, fontSize]);

  return <svg ref={ref} className={`max-w-full ${className}`} />;
};
