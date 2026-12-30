import React, {useEffect, useRef} from 'react';
import JsBarcode from 'jsbarcode';
import {isValidEan13} from '../utils/ean13';

export const BarcodeSvg: React.FC<{
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
  fontSize?: number;
  textMargin?: number;
  margin?: number;
  className?: string;
}> = ({
  value,
  height = 34,
  width = 1.4,
  displayValue = true,
  fontSize = 10,
  textMargin = 1,
  margin = 2,
  className = '',
}) => {
  const ref = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!ref.current || !value) return;
    const clean = value.trim();
    const useEan = isValidEan13(clean);
    const baseOpts: JsBarcode.Options & {textMargin?: number} = {
      width,
      height,
      displayValue,
      fontSize,
      textMargin,
      margin,
      background: '#ffffff',
      lineColor: '#000000',
    };
    try {
      JsBarcode(ref.current, clean, {
        format: useEan ? 'EAN13' : 'CODE128',
        ...baseOpts,
      } as JsBarcode.Options);
    } catch {
      try {
        JsBarcode(ref.current, clean, {
          format: 'CODE128',
          ...baseOpts,
        } as JsBarcode.Options);
      } catch {
        // leave empty if unrenderable
      }
    }
  }, [value, height, width, displayValue, fontSize, textMargin, margin]);

  return <svg ref={ref} className={`max-w-full ${className}`} />;
};
